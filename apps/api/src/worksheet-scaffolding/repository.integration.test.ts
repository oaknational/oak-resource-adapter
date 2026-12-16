import { downloadAvailability } from "./download-availability";
import { randomUUID } from "node:crypto";

import {
  adaptations,
  getDatabaseClient,
  JobStatus,
  jobs,
  resourceDocuments,
  transformationAttempts,
} from "@oaknational/resource-adapter-db";
import type { LessonContext } from "@oaknational/resource-adapter-contracts";
import { originalResourceDocuments } from "@oaknational/resource-adapter-original-resource-documents";
import type { ResourceDocument } from "@oaknational/resource-document";
import { eq, inArray, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { AdaptationAllowance } from "../usage/adaptation-allowance";

import { claimJob, createOrGetJob, JobNotRunningError } from "../jobs/job-repository";
import { transformationDefinitions } from "../transformations/registry";
import {
  acceptSuggestion,
  acceptPendingReview,
  completeWithheldAttempt,
  createAdaptationWithSourceDocument,
  createRetryAttempt,
  isAttemptComplete,
  findReopenableAdaptation,
  findResumableAdaptation,
  getAdaptationAttempt,
  getAdaptationHead,
  getAdaptationOriginal,
  getOpenSuggestion,
  getPendingReview,
  getPrimaryTransformationInput,
  createOperationAttempt,
  isAcceptedContribution,
  listOpenSuggestions,
  replaceAdaptationWithSourceDocument,
  storeOutputsAndAdvanceHead,
  completeSuggestionAttempt,
  undoPendingReview,
  type AdaptationCreationResult,
} from "./repository";

const describeWithDatabase =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? describe : describe.skip;

const lessonReference = {
  lessonSlug: "adopting-different-perspectives",
  programmeSlug: "english-primary-ks2",
} as const;

const lesson = {
  ...lessonReference,
  availableResources: ["worksheet"],
  keyStageSlug: "ks2",
  subjectSlug: "english",
  title: "Adopting different perspectives",
} as const;

function expectCreated(result: AdaptationCreationResult) {
  if (result.outcome !== "created") {
    throw new Error("Expected the adaptation to be created.");
  }
  return result;
}

describeWithDatabase("worksheet scaffolding repository integration", () => {
  const createdAdaptationIds: string[] = [];
  let worksheet: ResourceDocument;

  beforeAll(async () => {
    worksheet = await originalResourceDocuments.get({
      ...lessonReference,
      resourceType: "worksheet",
      source: "oak",
    });
  });

  afterEach(async () => {
    const ids = createdAdaptationIds.splice(0);
    if (ids.length > 0) {
      await getDatabaseClient().delete(adaptations).where(inArray(adaptations.id, ids));
    }
  });

  /** A job as its executor sees it: claimed by a run, so its attempt can store results. */
  async function createRunningJob(request: Parameters<typeof createOrGetJob>[0]) {
    const created = await createOrGetJob(request);
    await claimJob(created.job.id, `wrun_${randomUUID()}`);
    return created;
  }

  async function newAdaptation() {
    const teacherId = `integration-${randomUUID()}`;
    const created = expectCreated(
      await createAdaptationWithSourceDocument({
        allowance: "unlimited",
        capabilityId: "worksheetScaffolding",
        document: worksheet,
        lesson,
        teacherId,
      }),
    );
    createdAdaptationIds.push(created.adaptationId);
    return { ...created, teacherId };
  }

  async function newAttempt(adaptationId: string, resourceDocumentId: string) {
    const job = await createRunningJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { adaptationId, flowId: "worksheet-scaffolding", resourceDocumentId },
      kind: "suggestions.generate",
    });
    const attempt = await createOperationAttempt({
      adaptationId,
      idempotencyKey: `integration-${randomUUID()}`,
      jobId: job.job.id,
      kind: "suggestions.worksheet-scaffolding",
      resourceDocumentId,
    });
    return { attempt, jobId: job.job.id };
  }

  async function newRetryAttempt(
    adaptationId: string,
    resourceDocumentId: string,
    transformationId: string,
  ) {
    const job = await createRunningJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { adaptationId, flowId: "worksheet-scaffolding", resourceDocumentId },
      kind: "suggestions.generate",
    });
    return createRetryAttempt({ jobId: job.job.id, transformationId });
  }

  /** An adaptation whose head is a generated revision awaiting the teacher's decision. */
  async function newPendingReview() {
    const fixture = await newAcceptedSuggestion();
    const pendingHeadId = await storeOutputsAndAdvanceHead({
      adaptationId: fixture.adaptationId,
      attemptId: fixture.accepted.attempt.id,
      expectedHeadId: fixture.resourceDocumentId,
      outputs: [{ document: worksheet, purpose: "revised-resource" }],
      revisedPosition: 0,
    });
    return { ...fixture, pendingHeadId };
  }

  /** A suggestion the teacher applied, before its job has stored anything. */
  async function newAcceptedSuggestion() {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt: suggestionAttempt } = await newAttempt(
      adaptationId,
      resourceDocumentId,
    );
    await completeSuggestionAttempt({
      attemptId: suggestionAttempt.id,
      resourceDocumentId,
      suggestions: [
        {
          inputs: [],
          kind: "scaffold-add-word-bank",
          params: { supportLevel: "low" },
          reason: "Vocabulary support would help here.",
          targetBlockId: null,
        },
      ],
    });
    const [suggestion] = await listOpenSuggestions(resourceDocumentId);
    const currentHead = await getAdaptationHead(adaptationId);
    if (suggestion === undefined || currentHead === null) {
      throw new Error("The pending-review fixture could not be created.");
    }
    const applicationJob = await createRunningJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: {
        adaptationId,
        params: {},
        resourceDocumentId,
        suggestionId: suggestion.id,
      },
      kind: "suggestions.apply",
    });
    const accepted = await acceptSuggestion({
      adaptationId,
      head: currentHead,
      idempotencyKey: `integration-${randomUUID()}`,
      jobId: applicationJob.job.id,
      params: { supportLevel: "low" },
      suggestion,
    });
    return {
      accepted,
      adaptationId,
      applicationJobId: applicationJob.job.id,
      resourceDocumentId,
      suggestion,
    };
  }

  async function settleJobs(adaptationId: string) {
    await getDatabaseClient()
      .update(jobs)
      .set({ status: "succeeded", completedAt: new Date() })
      .where(sql`${jobs.input}->>'adaptationId' = ${adaptationId}`);
  }

  async function getDownloadHead(...args: Parameters<typeof getAdaptationHead>) {
    const head = await getAdaptationHead(...args);
    return head === null
      ? null
      : { ...head, downloadAvailability: downloadAvailability(head) };
  }

  it("exposes download eligibility only for an owned, completed and accepted generated head", async () => {
    const fixture = await newPendingReview();
    const { adaptationId, pendingHeadId, accepted } = fixture;
    const teacherId = accepted.adaptation.clerkUserId;
    expect(await getDownloadHead(adaptationId, "another-teacher")).toBeNull();
    expect((await getDownloadHead(adaptationId, teacherId))?.downloadAvailability).toBe(
      "busy",
    );
    await settleJobs(adaptationId);
    expect((await getDownloadHead(adaptationId, teacherId))?.downloadAvailability).toBe(
      "review",
    );
    await acceptPendingReview({
      adaptationId,
      attemptId: accepted.attempt.id,
      expectedHeadId: pendingHeadId,
    });
    const head = await getDownloadHead(adaptationId, teacherId);
    expect(head).toMatchObject({
      downloadAvailability: "available",
      storedDocument: { id: pendingHeadId },
    });
    await getDatabaseClient()
      .update(transformationAttempts)
      .set({ completedAt: null, acceptedAt: null })
      .where(eq(transformationAttempts.id, accepted.attempt.id));
    expect((await getDownloadHead(adaptationId, teacherId))?.downloadAvailability).toBe(
      "unavailable",
    );
    await getDatabaseClient()
      .update(transformationAttempts)
      .set({ completedAt: new Date(), acceptedAt: new Date() })
      .where(eq(transformationAttempts.id, accepted.attempt.id));
    await getDatabaseClient()
      .update(adaptations)
      .set({ abandonedAt: new Date() })
      .where(eq(adaptations.id, adaptationId));
    expect((await getDownloadHead(adaptationId, teacherId))?.downloadAvailability).toBe(
      "unavailable",
    );
  });

  it("finds the adaptation's original after its head has moved on", async () => {
    const { adaptationId, resourceDocumentId, pendingHeadId, accepted } =
      await newPendingReview();
    await acceptPendingReview({
      adaptationId,
      attemptId: accepted.attempt.id,
      expectedHeadId: pendingHeadId,
    });
    expect((await getAdaptationHead(adaptationId))?.storedDocument.id).toBe(
      pendingHeadId,
    );
    expect(await getAdaptationOriginal(adaptationId)).toMatchObject({
      id: resourceDocumentId,
      origin: "oak_resource",
    });
    const other = await newAdaptation();
    expect(await getAdaptationOriginal(other.adaptationId)).toBeNull();
  });

  it.each(["queued", "running"] as const)(
    "permits an accepted head while suggestion generation is %s",
    async (status) => {
      const { adaptationId, pendingHeadId, accepted } = await newPendingReview();
      await settleJobs(adaptationId);
      await acceptPendingReview({
        adaptationId,
        attemptId: accepted.attempt.id,
        expectedHeadId: pendingHeadId,
      });
      const generation = await createOrGetJob({
        kind: "suggestions.generate",
        idempotencyKey: `integration-${randomUUID()}`,
        input: {
          adaptationId,
          resourceDocumentId: pendingHeadId,
          flowId: "worksheet-scaffolding",
        },
      });
      await getDatabaseClient()
        .update(jobs)
        .set({ status })
        .where(eq(jobs.id, generation.job.id));
      expect(await getDownloadHead(adaptationId)).toMatchObject({
        downloadAvailability: "available",
        storedDocument: { id: pendingHeadId },
      });
    },
  );

  it("blocks export during operations on an earlier head and permits the accepted removal output", async () => {
    const { adaptationId, pendingHeadId, resourceDocumentId, accepted } =
      await newPendingReview();
    await settleJobs(adaptationId);
    await acceptPendingReview({
      adaptationId,
      attemptId: accepted.attempt.id,
      expectedHeadId: pendingHeadId,
    });
    const work = await createRunningJob({
      kind: "transformations.remove",
      idempotencyKey: `integration-${randomUUID()}`,
      input: { adaptationId, resourceDocumentId },
    });
    expect((await getDownloadHead(adaptationId))?.downloadAvailability).toBe("busy");
    const attempt = await createOperationAttempt({
      adaptationId,
      idempotencyKey: `integration-${randomUUID()}`,
      jobId: work.job.id,
      kind: "transformations.remove",
      resourceDocumentId: pendingHeadId,
    });
    const removedHeadId = await storeOutputsAndAdvanceHead({
      adaptationId,
      attemptId: attempt.id,
      expectedHeadId: pendingHeadId,
      outputs: [{ document: worksheet, purpose: "revised-resource" }],
      revisedPosition: 0,
      review: "accepted",
    });
    expect((await getDownloadHead(adaptationId))?.downloadAvailability).toBe("busy");
    await settleJobs(adaptationId);
    expect(await getDownloadHead(adaptationId)).toMatchObject({
      downloadAvailability: "available",
      storedDocument: { id: removedHeadId },
    });
  });

  it("makes the original head unavailable after undo without losing the worksheet", async () => {
    const { adaptationId, pendingHeadId, resourceDocumentId, accepted } =
      await newPendingReview();
    await settleJobs(adaptationId);
    await undoPendingReview({
      adaptationId,
      expectedHeadId: pendingHeadId,
      previousHeadId: resourceDocumentId,
      transformationId: accepted.transformation.id,
    });
    expect(await getDownloadHead(adaptationId)).toMatchObject({
      downloadAvailability: "original",
      storedDocument: { id: resourceDocumentId, document: worksheet },
    });
  });

  it("points a new adaptation's head at the worksheet it stored", async () => {
    const { adaptationId, resourceDocumentId, teacherId } = await newAdaptation();

    const head = await getAdaptationHead(adaptationId, teacherId);

    expect(head?.storedDocument.id).toBe(resourceDocumentId);
    await expect(getAdaptationHead(adaptationId, "someone-else")).resolves.toBeNull();
  });

  it("reads back stored offers in the order they were generated", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);

    await completeSuggestionAttempt({
      attemptId: attempt.id,
      resourceDocumentId: resourceDocumentId,
      suggestions: [
        {
          inputs: [],
          kind: "scaffold-add-word-bank",
          params: { supportLevel: "low" },
          reason: "The first offer.",
          targetBlockId: null,
        },
        {
          inputs: [],
          kind: "scaffold-chunk-tasks",
          params: { supportLevel: "low" },
          reason: "The second offer.",
          targetBlockId: null,
        },
      ],
    });

    await expect(listOpenSuggestions(resourceDocumentId)).resolves.toMatchObject([
      { position: 0, reason: "The first offer." },
      { position: 1, reason: "The second offer." },
    ]);
  });

  it("reads back the choices an offer was made with", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);
    const offered = transformationDefinitions["scaffold-add-word-bank"].inputs;
    expect(offered?.[0]?.options.map(({ value }) => value)).toEqual(["low"]);

    await completeSuggestionAttempt({
      attemptId: attempt.id,
      resourceDocumentId,
      suggestions: [
        {
          inputs: offered ?? [],
          kind: "scaffold-add-word-bank",
          params: { supportLevel: "low" },
          reason: "Vocabulary support would help here.",
          targetBlockId: null,
        },
      ],
    });

    const [stored] = await listOpenSuggestions(resourceDocumentId);
    expect(stored?.inputs).toEqual(offered);
  });

  it("stores an empty suggestion result durably", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);

    await completeSuggestionAttempt({
      attemptId: attempt.id,
      resourceDocumentId: resourceDocumentId,
      suggestions: [],
    });

    await expect(isAttemptComplete(attempt.id)).resolves.toBe(true);
    await expect(listOpenSuggestions(resourceDocumentId)).resolves.toEqual([]);
  });

  it("replaces earlier offers with a retry's suggestions", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);
    await completeSuggestionAttempt({
      attemptId: attempt.id,
      resourceDocumentId,
      suggestions: [
        {
          inputs: [],
          kind: "scaffold-add-word-bank",
          params: { supportLevel: "low" },
          reason: "The original offer.",
          targetBlockId: null,
        },
      ],
    });
    const [originalSuggestion] = await listOpenSuggestions(resourceDocumentId);
    if (originalSuggestion === undefined) {
      throw new Error("The original offer was not stored.");
    }
    const retryAttempt = await newRetryAttempt(
      adaptationId,
      resourceDocumentId,
      attempt.transformationId,
    );

    await completeSuggestionAttempt({
      attemptId: retryAttempt.id,
      resourceDocumentId,
      suggestions: [
        {
          inputs: [],
          kind: "scaffold-chunk-tasks",
          params: { supportLevel: "low" },
          reason: "The replacement offer.",
          targetBlockId: null,
        },
      ],
    });

    await expect(listOpenSuggestions(resourceDocumentId)).resolves.toMatchObject([
      { reason: "The replacement offer." },
    ]);
    await expect(
      getOpenSuggestion(originalSuggestion.id, resourceDocumentId),
    ).resolves.toBeNull();
  });

  it("clears open suggestions and invalidates earlier IDs after an empty retry", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);
    await completeSuggestionAttempt({
      attemptId: attempt.id,
      resourceDocumentId,
      suggestions: [
        {
          inputs: [],
          kind: "scaffold-add-word-bank",
          params: { supportLevel: "low" },
          reason: "The original offer.",
          targetBlockId: null,
        },
      ],
    });
    const [originalSuggestion] = await listOpenSuggestions(resourceDocumentId);
    if (originalSuggestion === undefined) {
      throw new Error("The original offer was not stored.");
    }
    const retryAttempt = await newRetryAttempt(
      adaptationId,
      resourceDocumentId,
      attempt.transformationId,
    );

    await completeSuggestionAttempt({
      attemptId: retryAttempt.id,
      resourceDocumentId,
      suggestions: [],
    });

    await expect(listOpenSuggestions(resourceDocumentId)).resolves.toEqual([]);
    await expect(
      getOpenSuggestion(originalSuggestion.id, resourceDocumentId),
    ).resolves.toBeNull();
  });

  it("keeps current offers available while a retry is incomplete", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);
    await completeSuggestionAttempt({
      attemptId: attempt.id,
      resourceDocumentId,
      suggestions: [
        {
          inputs: [],
          kind: "scaffold-add-word-bank",
          params: { supportLevel: "low" },
          reason: "The current offer.",
          targetBlockId: null,
        },
      ],
    });
    const [currentSuggestion] = await listOpenSuggestions(resourceDocumentId);
    if (currentSuggestion === undefined) {
      throw new Error("The current offer was not stored.");
    }

    await newRetryAttempt(adaptationId, resourceDocumentId, attempt.transformationId);

    await expect(listOpenSuggestions(resourceDocumentId)).resolves.toMatchObject([
      { id: currentSuggestion.id, reason: "The current offer." },
    ]);
    await expect(
      getOpenSuggestion(currentSuggestion.id, resourceDocumentId),
    ).resolves.toMatchObject({ id: currentSuggestion.id });
  });

  it("lets only one request accept an offer", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);
    await completeSuggestionAttempt({
      attemptId: attempt.id,
      resourceDocumentId: resourceDocumentId,
      suggestions: [
        {
          inputs: [],
          kind: "scaffold-add-word-bank",
          params: { supportLevel: "low" },
          reason: "The only offer.",
          targetBlockId: null,
        },
      ],
    });
    const [suggestion] = await listOpenSuggestions(resourceDocumentId);
    if (suggestion === undefined) {
      throw new Error("The offer was not stored.");
    }
    const head = await getAdaptationHead(adaptationId);
    if (head === null) {
      throw new Error("The adaptation head is missing.");
    }

    const accept = async () => {
      const job = await createOrGetJob({
        idempotencyKey: `integration-${randomUUID()}`,
        input: {
          adaptationId,
          params: {},
          resourceDocumentId,
          suggestionId: suggestion.id,
        },
        kind: "suggestions.apply",
      });
      return acceptSuggestion({
        adaptationId,
        head,
        idempotencyKey: `integration-${randomUUID()}`,
        jobId: job.job.id,
        params: { supportLevel: "low" },
        suggestion,
      });
    };

    await expect(accept()).resolves.toMatchObject({
      suggestion: { id: suggestion.id },
    });
    await expect(accept()).rejects.toThrow("accepted by another request");
    await expect(
      getOpenSuggestion(suggestion.id, resourceDocumentId),
    ).resolves.toBeNull();
  });

  it("advances the head only while it still points at the consumed document", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();
    const { attempt } = await newAttempt(adaptationId, resourceDocumentId);

    const nextHeadId = await storeOutputsAndAdvanceHead({
      adaptationId,
      attemptId: attempt.id,
      expectedHeadId: resourceDocumentId,
      outputs: [{ document: worksheet, purpose: "revised-resource" }],
      revisedPosition: 0,
    });

    await expect(getAdaptationHead(adaptationId)).resolves.toMatchObject({
      storedDocument: { id: nextHeadId },
    });

    const { attempt: second } = await newAttempt(adaptationId, nextHeadId);
    await expect(
      storeOutputsAndAdvanceHead({
        adaptationId,
        attemptId: second.id,
        expectedHeadId: resourceDocumentId,
        outputs: [{ document: worksheet, purpose: "revised-resource" }],
        revisedPosition: 0,
      }),
    ).rejects.toThrow("head changed");
  });

  it("does not advance an adaptation with another adaptation's attempt", async () => {
    const first = await newAdaptation();
    const second = await newAdaptation();
    const { attempt } = await newAttempt(
      second.adaptationId,
      second.resourceDocumentId,
    );

    await expect(
      storeOutputsAndAdvanceHead({
        adaptationId: first.adaptationId,
        attemptId: attempt.id,
        expectedHeadId: first.resourceDocumentId,
        outputs: [{ document: worksheet, purpose: "revised-resource" }],
        revisedPosition: 0,
      }),
    ).rejects.toThrow("head changed");
    await expect(getAdaptationHead(first.adaptationId)).resolves.toMatchObject({
      storedDocument: { id: first.resourceDocumentId },
    });
  });

  it("reports the head's unaccepted attempt as awaiting a decision", async () => {
    const { accepted, adaptationId, pendingHeadId, resourceDocumentId } =
      await newPendingReview();

    await expect(getPendingReview(pendingHeadId)).resolves.toMatchObject({
      attempt: { acceptedAt: null, id: accepted.attempt.id },
      suggestion: { reason: "Vocabulary support would help here." },
      transformation: { id: accepted.transformation.id },
    });
    await expect(
      isAcceptedContribution(adaptationId, accepted.transformation.id),
    ).resolves.toBe(false);
    await expect(
      getPrimaryTransformationInput(accepted.transformation.id),
    ).resolves.toMatchObject({ id: resourceDocumentId });
  });

  it("records moderation on the attempt in the transaction that moves the head", async () => {
    const { accepted, adaptationId, resourceDocumentId } =
      await newAcceptedSuggestion();

    const headId = await storeOutputsAndAdvanceHead({
      adaptationId,
      attemptId: accepted.attempt.id,
      expectedHeadId: resourceDocumentId,
      moderation: {
        result: "guidance-required",
        categories: ["p/practical-activities"],
      },
      outputs: [{ document: worksheet, purpose: "revised-resource" }],
      revisedPosition: 0,
    });

    const pending = await getPendingReview(headId);
    expect(pending?.attempt).toMatchObject({
      moderationCategories: ["p/practical-activities"],
      moderationResult: "guidance-required",
    });
  });

  describe("once a deadline has failed the attempt's job", () => {
    const timeOut = (jobId: string) =>
      getDatabaseClient()
        .update(jobs)
        .set({ failureCode: "job_timed_out", status: JobStatus.FAILED })
        .where(eq(jobs.id, jobId));
    const outputsOf = (attemptId: string) =>
      getDatabaseClient()
        .select({ id: resourceDocuments.id })
        .from(resourceDocuments)
        .where(eq(resourceDocuments.transformationAttemptId, attemptId));

    it("stores no suggestions", async () => {
      const { adaptationId, resourceDocumentId } = await newAdaptation();
      const { attempt, jobId } = await newAttempt(adaptationId, resourceDocumentId);
      await timeOut(jobId);

      await expect(
        completeSuggestionAttempt({
          attemptId: attempt.id,
          resourceDocumentId,
          suggestions: [
            {
              inputs: [],
              kind: "scaffold-add-word-bank",
              params: { supportLevel: "low" },
              reason: "Vocabulary support would help here.",
              targetBlockId: null,
            },
          ],
        }),
      ).rejects.toBeInstanceOf(JobNotRunningError);
      expect(await listOpenSuggestions(resourceDocumentId)).toEqual([]);
      expect(await isAttemptComplete(attempt.id)).toBe(false);
    });

    it("stores no outputs and leaves the head where it was", async () => {
      const { accepted, adaptationId, applicationJobId, resourceDocumentId } =
        await newAcceptedSuggestion();
      await timeOut(applicationJobId);

      await expect(
        storeOutputsAndAdvanceHead({
          adaptationId,
          attemptId: accepted.attempt.id,
          expectedHeadId: resourceDocumentId,
          outputs: [{ document: worksheet, purpose: "revised-resource" }],
          revisedPosition: 0,
        }),
      ).rejects.toBeInstanceOf(JobNotRunningError);
      expect((await getAdaptationHead(adaptationId))?.storedDocument.id).toBe(
        resourceDocumentId,
      );
      expect(await outputsOf(accepted.attempt.id)).toEqual([]);
      expect(await isAttemptComplete(accepted.attempt.id)).toBe(false);
    });

    it("leaves a withheld attempt incomplete", async () => {
      const { accepted, applicationJobId } = await newAcceptedSuggestion();
      await timeOut(applicationJobId);

      await expect(
        completeWithheldAttempt({
          attemptId: accepted.attempt.id,
          moderation: {
            result: "toxic",
            categories: ["t/encourages-harmful-behaviour"],
          },
        }),
      ).rejects.toBeInstanceOf(JobNotRunningError);
      expect(await isAttemptComplete(accepted.attempt.id)).toBe(false);
    });
  });

  it("completes a withheld attempt without moving the head", async () => {
    const { accepted, adaptationId, applicationJobId, resourceDocumentId } =
      await newAcceptedSuggestion();

    await completeWithheldAttempt({
      attemptId: accepted.attempt.id,
      moderation: { result: "toxic", categories: ["t/encourages-harmful-behaviour"] },
    });

    expect((await getAdaptationHead(adaptationId))?.storedDocument.id).toBe(
      resourceDocumentId,
    );
    expect(await getPendingReview(resourceDocumentId)).toBeNull();
    expect(await isAttemptComplete(accepted.attempt.id)).toBe(true);
    const byJob = await getAdaptationAttempt(adaptationId, { jobId: applicationJobId });
    expect(byJob?.attempt).toMatchObject({
      acceptedAt: null,
      id: accepted.attempt.id,
      moderationCategories: ["t/encourages-harmful-behaviour"],
      moderationResult: "toxic",
    });
    expect(byJob?.transformation.id).toBe(accepted.transformation.id);
  });

  it("leaves an already completed attempt's moderation alone", async () => {
    const { accepted } = await newAcceptedSuggestion();
    await completeWithheldAttempt({
      attemptId: accepted.attempt.id,
      moderation: { result: "toxic", categories: ["t/encourages-harmful-behaviour"] },
    });

    await completeWithheldAttempt({
      attemptId: accepted.attempt.id,
      moderation: { result: "highly-sensitive", categories: ["n/self-harm-suicide"] },
    });

    const found = await getAdaptationAttempt(accepted.adaptation.id, {
      attemptId: accepted.attempt.id,
    });
    expect(found?.attempt.moderationResult).toBe("toxic");
  });

  it("finds an attempt only within its own adaptation", async () => {
    const { accepted } = await newAcceptedSuggestion();
    const other = await newAdaptation();

    expect(
      await getAdaptationAttempt(other.adaptationId, {
        attemptId: accepted.attempt.id,
      }),
    ).toBeNull();
  });

  it("refuses a moderation result without its categories", async () => {
    const { accepted } = await newAcceptedSuggestion();

    await expect(
      getDatabaseClient()
        .update(transformationAttempts)
        .set({ moderationResult: "safe" })
        .where(eq(transformationAttempts.id, accepted.attempt.id)),
    ).rejects.toThrow();
  });

  it("numbers a retry after the attempt it follows", async () => {
    const { accepted, adaptationId, pendingHeadId } = await newPendingReview();
    const retryJob = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: {
        adaptationId,
        attemptId: accepted.attempt.id,
        resourceDocumentId: pendingHeadId,
      },
      kind: "transformations.retry",
    });

    await expect(
      createRetryAttempt({
        jobId: retryJob.job.id,
        transformationId: accepted.transformation.id,
      }),
    ).resolves.toMatchObject({ attemptNumber: 2 });
  });

  it("resolves a redelivered retry job to the attempt it already created", async () => {
    const { accepted, adaptationId, pendingHeadId } = await newPendingReview();
    const retryJob = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: {
        adaptationId,
        attemptId: accepted.attempt.id,
        resourceDocumentId: pendingHeadId,
      },
      kind: "transformations.retry",
    });
    const request = {
      jobId: retryJob.job.id,
      transformationId: accepted.transformation.id,
    };

    const first = await createRetryAttempt(request);

    await expect(createRetryAttempt(request)).resolves.toMatchObject({ id: first.id });
  });

  it("stamps acceptance on the attempt that still owns the head", async () => {
    const { accepted, adaptationId, pendingHeadId } = await newPendingReview();

    await expect(
      acceptPendingReview({
        adaptationId,
        attemptId: accepted.attempt.id,
        expectedHeadId: pendingHeadId,
      }),
    ).resolves.toBe(true);
    await expect(getPendingReview(pendingHeadId)).resolves.toBeNull();
    const [acceptedAttempt] = await getDatabaseClient()
      .select({ acceptedAt: transformationAttempts.acceptedAt })
      .from(transformationAttempts)
      .where(eq(transformationAttempts.id, accepted.attempt.id));
    expect(acceptedAttempt?.acceptedAt).toBeInstanceOf(Date);
    await expect(
      isAcceptedContribution(adaptationId, accepted.transformation.id),
    ).resolves.toBe(true);
  });

  it("refuses to accept an attempt that no longer owns the head", async () => {
    const { accepted, adaptationId, resourceDocumentId } = await newPendingReview();

    await expect(
      acceptPendingReview({
        adaptationId,
        attemptId: accepted.attempt.id,
        expectedHeadId: resourceDocumentId,
      }),
    ).resolves.toBe(false);
  });

  it("refuses an attempt from another adaptation even when the expected head is current", async () => {
    const first = await newPendingReview();
    const second = await newPendingReview();

    await expect(
      acceptPendingReview({
        adaptationId: first.adaptationId,
        attemptId: second.accepted.attempt.id,
        expectedHeadId: first.pendingHeadId,
      }),
    ).resolves.toBe(false);
    await expect(getPendingReview(first.pendingHeadId)).resolves.not.toBeNull();
    await expect(getPendingReview(second.pendingHeadId)).resolves.not.toBeNull();
  });

  it("does not install a retry after its pending predecessor was accepted", async () => {
    const { accepted, adaptationId, pendingHeadId } = await newPendingReview();
    const retryJob = await createRunningJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { adaptationId, attemptId: accepted.attempt.id },
      kind: "transformations.retry",
    });
    const retryAttempt = await createRetryAttempt({
      jobId: retryJob.job.id,
      transformationId: accepted.transformation.id,
    });
    await acceptPendingReview({
      adaptationId,
      attemptId: accepted.attempt.id,
      expectedHeadId: pendingHeadId,
    });

    await expect(
      storeOutputsAndAdvanceHead({
        adaptationId,
        attemptId: retryAttempt.id,
        expectedHeadId: pendingHeadId,
        expectedPendingAttemptId: accepted.attempt.id,
        outputs: [{ document: worksheet, purpose: "revised-resource" }],
        revisedPosition: 0,
      }),
    ).rejects.toThrow("head changed");
    await expect(getAdaptationHead(adaptationId)).resolves.toMatchObject({
      storedDocument: { id: pendingHeadId },
    });
  });

  it("moves undo back to the input and discards the generated work", async () => {
    const { accepted, adaptationId, pendingHeadId, resourceDocumentId, suggestion } =
      await newPendingReview();

    await expect(
      undoPendingReview({
        adaptationId,
        expectedHeadId: pendingHeadId,
        previousHeadId: resourceDocumentId,
        transformationId: accepted.transformation.id,
      }),
    ).resolves.toBe(true);

    await expect(getAdaptationHead(adaptationId)).resolves.toMatchObject({
      storedDocument: { id: resourceDocumentId },
    });
    const [reopened] = await listOpenSuggestions(resourceDocumentId);
    expect(reopened).toMatchObject({
      id: suggestion.id,
      reason: "Vocabulary support would help here.",
      undoCount: 1,
    });
    const [survivingDocument] = await getDatabaseClient()
      .select({ id: resourceDocuments.id })
      .from(resourceDocuments)
      .where(eq(resourceDocuments.id, pendingHeadId));
    expect(survivingDocument).toBeUndefined();
  });

  it("refuses to undo an attempt that no longer owns the head", async () => {
    const { accepted, adaptationId, resourceDocumentId } = await newPendingReview();

    await expect(
      undoPendingReview({
        adaptationId,
        expectedHeadId: resourceDocumentId,
        previousHeadId: resourceDocumentId,
        transformationId: accepted.transformation.id,
      }),
    ).resolves.toBe(false);
  });

  it("refuses to undo a transformation from another adaptation", async () => {
    const first = await newPendingReview();
    const second = await newPendingReview();

    await expect(
      undoPendingReview({
        adaptationId: first.adaptationId,
        expectedHeadId: first.pendingHeadId,
        previousHeadId: first.resourceDocumentId,
        transformationId: second.accepted.transformation.id,
      }),
    ).resolves.toBe(false);
    await expect(getAdaptationHead(first.adaptationId)).resolves.toMatchObject({
      storedDocument: { id: first.pendingHeadId },
    });
  });

  describe("resumable work", () => {
    function resumableQuery(teacherId: string) {
      return {
        capabilityId: "worksheetScaffolding",
        lesson,
        notBefore: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        teacherId,
      };
    }

    /** Mirrors application up to the point where the generated scaffold awaits review. */
    async function withPendingScaffold() {
      const created = await newAdaptation();
      const { attempt } = await newAttempt(
        created.adaptationId,
        created.resourceDocumentId,
      );
      await completeSuggestionAttempt({
        attemptId: attempt.id,
        resourceDocumentId: created.resourceDocumentId,
        suggestions: [
          {
            inputs: [],
            kind: "scaffold-add-word-bank",
            params: { supportLevel: "low" },
            reason: "The offer the teacher accepted.",
            targetBlockId: null,
          },
        ],
      });
      const [suggestion] = await listOpenSuggestions(created.resourceDocumentId);
      const head = await getAdaptationHead(created.adaptationId);
      if (suggestion === undefined || head === null) {
        throw new Error("The adaptation was not set up.");
      }
      const applyJob = await createRunningJob({
        idempotencyKey: `integration-${randomUUID()}`,
        input: {
          adaptationId: created.adaptationId,
          params: {},
          resourceDocumentId: created.resourceDocumentId,
          suggestionId: suggestion.id,
        },
        kind: "suggestions.apply",
      });
      const accepted = await acceptSuggestion({
        adaptationId: created.adaptationId,
        head,
        idempotencyKey: `integration-${randomUUID()}`,
        jobId: applyJob.job.id,
        params: { supportLevel: "low" },
        suggestion,
      });
      await storeOutputsAndAdvanceHead({
        adaptationId: created.adaptationId,
        attemptId: accepted.attempt.id,
        expectedHeadId: created.resourceDocumentId,
        outputs: [
          {
            document: {
              ...worksheet,
              content: worksheet.content.map((node, index) =>
                index === 0
                  ? {
                      ...node,
                      extensions: {
                        ...node.extensions,
                        "oak:contribution": accepted.transformation.id,
                      },
                    }
                  : node,
              ),
            },
            purpose: "revised-resource",
          },
        ],
        revisedPosition: 0,
      });
      await getDatabaseClient()
        .update(jobs)
        .set({ status: JobStatus.SUCCEEDED })
        .where(eq(jobs.id, applyJob.job.id));
      return created;
    }

    it("ignores an adaptation the teacher never changed", async () => {
      const { teacherId } = await newAdaptation();

      await expect(
        findResumableAdaptation(resumableQuery(teacherId)),
      ).resolves.toBeNull();
    });

    it("offers an adaptation whose generated scaffold is awaiting review", async () => {
      const { adaptationId, teacherId } = await withPendingScaffold();

      await expect(
        findResumableAdaptation(resumableQuery(teacherId)),
      ).resolves.toMatchObject({ id: adaptationId });
    });

    it("stops offering work the teacher replaced", async () => {
      const { adaptationId, teacherId } = await withPendingScaffold();

      const replacement = expectCreated(
        await replaceAdaptationWithSourceDocument({
          allowance: "unlimited",
          capabilityId: "worksheetScaffolding",
          document: worksheet,
          lesson,
          replacingAdaptationId: adaptationId,
          replacementRequestId: randomUUID(),
          teacherId,
        }),
      );
      createdAdaptationIds.push(replacement.adaptationId);

      await expect(
        findResumableAdaptation(resumableQuery(teacherId)),
      ).resolves.toBeNull();
    });

    it("replays the same replacement request without creating another adaptation", async () => {
      const { adaptationId, teacherId } = await withPendingScaffold();
      const replacementRequestId = randomUUID();
      const replace = () =>
        replaceAdaptationWithSourceDocument({
          allowance: "unlimited",
          capabilityId: "worksheetScaffolding",
          document: worksheet,
          lesson,
          replacingAdaptationId: adaptationId,
          replacementRequestId,
          teacherId,
        });

      const first = expectCreated(await replace());
      createdAdaptationIds.push(first.adaptationId);

      await expect(replace()).resolves.toEqual(first);
    });

    it("refuses a second, distinct replacement of abandoned work", async () => {
      const { adaptationId, teacherId } = await withPendingScaffold();
      const replace = (replacementRequestId: string) =>
        replaceAdaptationWithSourceDocument({
          allowance: "unlimited",
          capabilityId: "worksheetScaffolding",
          document: worksheet,
          lesson,
          replacingAdaptationId: adaptationId,
          replacementRequestId,
          teacherId,
        });

      const first = expectCreated(await replace(randomUUID()));
      createdAdaptationIds.push(first.adaptationId);

      await expect(replace(randomUUID())).rejects.toThrow("could not be replaced");
    });

    it("reopens an adaptation the teacher never changed", async () => {
      const { adaptationId, teacherId } = await newAdaptation();

      await expect(
        findReopenableAdaptation(resumableQuery(teacherId)),
      ).resolves.toEqual({ id: adaptationId });
    });

    it("does not reopen an adaptation with a scaffold", async () => {
      const { teacherId } = await withPendingScaffold();

      await expect(
        findReopenableAdaptation(resumableQuery(teacherId)),
      ).resolves.toBeNull();
    });

    it("reopens the replacement rather than the work it abandoned", async () => {
      const { adaptationId, teacherId } = await newAdaptation();
      const replacement = expectCreated(
        await replaceAdaptationWithSourceDocument({
          allowance: "unlimited",
          capabilityId: "worksheetScaffolding",
          document: worksheet,
          lesson,
          replacingAdaptationId: adaptationId,
          replacementRequestId: randomUUID(),
          teacherId,
        }),
      );
      createdAdaptationIds.push(replacement.adaptationId);

      await expect(
        findReopenableAdaptation(resumableQuery(teacherId)),
      ).resolves.toEqual({ id: replacement.adaptationId });
    });

    it("does not offer one teacher's work to another", async () => {
      await withPendingScaffold();

      await expect(
        findResumableAdaptation(resumableQuery(`integration-${randomUUID()}`)),
      ).resolves.toBeNull();
    });

    it("does not offer work older than the window", async () => {
      const { teacherId } = await withPendingScaffold();

      await expect(
        findResumableAdaptation({
          ...resumableQuery(teacherId),
          notBefore: new Date(Date.now() + 60_000),
        }),
      ).resolves.toBeNull();
    });

    it("does not offer work whose stored document no longer parses", async () => {
      const { adaptationId, teacherId } = await withPendingScaffold();
      const database = getDatabaseClient();
      const [adaptation] = await database
        .select({ headId: adaptations.headResourceDocumentId })
        .from(adaptations)
        .where(eq(adaptations.id, adaptationId));
      if (!adaptation?.headId) {
        throw new Error("The adaptation has no head.");
      }
      await database
        .update(resourceDocuments)
        .set({
          document: {
            ...worksheet,
            content: [
              {
                id: "table-before-table-cells",
                type: "table",
                role: "data",
                header: [[{ type: "text", text: "Verb" }]],
                rows: [[{ kind: "empty" }]],
              },
            ],
          },
        })
        .where(eq(resourceDocuments.id, adaptation.headId));
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

      await expect(
        findResumableAdaptation(resumableQuery(teacherId)),
      ).resolves.toBeNull();
      expect(consoleError).toHaveBeenCalledWith(
        expect.objectContaining({
          cause: expect.objectContaining({ code: "invalid_document" }),
        }),
      );
      consoleError.mockRestore();
    });

    it("counts present scaffolds and reports that the generated head is pending", async () => {
      const { adaptationId, teacherId } = await withPendingScaffold();

      const offered = await findResumableAdaptation(resumableQuery(teacherId));

      expect(offered).toMatchObject({
        id: adaptationId,
        pendingScaffoldCount: 1,
        scaffoldCount: 1,
      });
    });
  });

  it("replaces old work and stores the new worksheet atomically", async () => {
    const previous = await newAdaptation();

    const replacement = expectCreated(
      await replaceAdaptationWithSourceDocument({
        allowance: "unlimited",
        capabilityId: "worksheetScaffolding",
        document: worksheet,
        lesson,
        replacingAdaptationId: previous.adaptationId,
        replacementRequestId: randomUUID(),
        teacherId: previous.teacherId,
      }),
    );
    createdAdaptationIds.push(replacement.adaptationId);

    await expect(getAdaptationHead(replacement.adaptationId)).resolves.toMatchObject({
      storedDocument: { id: replacement.resourceDocumentId },
    });
    const [old] = await getDatabaseClient()
      .select({ abandonedAt: adaptations.abandonedAt })
      .from(adaptations)
      .where(eq(adaptations.id, previous.adaptationId));
    expect(old?.abandonedAt).toBeInstanceOf(Date);
  });

  it("refuses to replace work from another capability or lesson", async () => {
    const previous = await newAdaptation();
    const replace = (overrides: { capabilityId?: string; lesson?: LessonContext }) =>
      replaceAdaptationWithSourceDocument({
        allowance: "unlimited",
        capabilityId: overrides.capabilityId ?? "worksheetScaffolding",
        document: worksheet,
        lesson: overrides.lesson ?? lesson,
        replacingAdaptationId: previous.adaptationId,
        replacementRequestId: randomUUID(),
        teacherId: previous.teacherId,
      });

    await expect(replace({ capabilityId: "anotherCapability" })).rejects.toThrow(
      "could not be replaced",
    );
    await expect(
      replace({ lesson: { ...lesson, lessonSlug: "another-lesson" } }),
    ).rejects.toThrow("could not be replaced");

    const [old] = await getDatabaseClient()
      .select({ abandonedAt: adaptations.abandonedAt })
      .from(adaptations)
      .where(eq(adaptations.id, previous.adaptationId));
    expect(old?.abandonedAt).toBeNull();
  });

  it("returns no head once the adaptation's document is gone", async () => {
    const { adaptationId, resourceDocumentId } = await newAdaptation();

    await getDatabaseClient()
      .update(adaptations)
      .set({ headResourceDocumentId: null })
      .where(eq(adaptations.id, adaptationId));
    await getDatabaseClient()
      .delete(resourceDocuments)
      .where(eq(resourceDocuments.id, resourceDocumentId));

    await expect(getAdaptationHead(adaptationId)).resolves.toBeNull();
  });

  describe("the monthly allowance", () => {
    const allowanceOf = (limit: number, since = new Date(0)) => ({ limit, since });

    async function adapt(
      teacherId: string,
      lessonSlug: string,
      allowance: AdaptationAllowance,
    ) {
      const result = await createAdaptationWithSourceDocument({
        allowance,
        capabilityId: "worksheetScaffolding",
        document: worksheet,
        lesson: { ...lesson, lessonSlug },
        teacherId,
      });
      if (result.outcome === "created") {
        createdAdaptationIds.push(result.adaptationId);
      }
      return result;
    }

    async function startOver(
      previous: Readonly<{ adaptationId: string }>,
      teacherId: string,
      allowance: AdaptationAllowance,
    ) {
      const result = await replaceAdaptationWithSourceDocument({
        allowance,
        capabilityId: "worksheetScaffolding",
        document: worksheet,
        lesson: { ...lesson, lessonSlug: "first" },
        replacingAdaptationId: previous.adaptationId,
        replacementRequestId: randomUUID(),
        teacherId,
      });
      if (result.outcome === "created") {
        createdAdaptationIds.push(result.adaptationId);
      }
      return result;
    }

    const allowanceStarted = new Date("2000-01-02T00:00:00.000Z");

    /**
     * Fixed times, not ones read back from the clock: an insert in the same
     * millisecond as a clock-derived start lands before it and goes uncounted.
     */
    async function fromBeforeTheAllowance({
      adaptationId,
    }: Readonly<{ adaptationId: string }>) {
      await getDatabaseClient()
        .update(adaptations)
        .set({ createdAt: new Date("2000-01-01T00:00:00.000Z") })
        .where(eq(adaptations.id, adaptationId));
    }

    it("refuses a resource beyond the limit", async () => {
      const teacherId = `integration-${randomUUID()}`;
      for (const lessonSlug of ["first", "second", "third"]) {
        await expect(
          adapt(teacherId, lessonSlug, allowanceOf(3)),
        ).resolves.toMatchObject({
          outcome: "created",
        });
      }

      await expect(adapt(teacherId, "fourth", allowanceOf(3))).resolves.toEqual({
        outcome: "usageLimitReached",
      });
    });

    it("admits a resource already counted, even at the limit", async () => {
      const teacherId = `integration-${randomUUID()}`;
      await adapt(teacherId, "first", allowanceOf(1));

      await expect(adapt(teacherId, "first", allowanceOf(1))).resolves.toMatchObject({
        outcome: "created",
      });
    });

    it("counts only adaptations since the allowance started", async () => {
      const teacherId = `integration-${randomUUID()}`;
      await fromBeforeTheAllowance(
        expectCreated(await adapt(teacherId, "first", allowanceOf(1))),
      );

      await expect(
        adapt(teacherId, "second", allowanceOf(1, allowanceStarted)),
      ).resolves.toMatchObject({ outcome: "created" });
    });

    it("lets a teacher start over on a counted resource at the limit", async () => {
      const teacherId = `integration-${randomUUID()}`;
      const original = expectCreated(await adapt(teacherId, "first", allowanceOf(1)));

      await expect(
        startOver(original, teacherId, allowanceOf(1)),
      ).resolves.toMatchObject({ outcome: "created" });
    });

    it("refuses to start over earlier work without abandoning it", async () => {
      const teacherId = `integration-${randomUUID()}`;
      const original = expectCreated(await adapt(teacherId, "first", allowanceOf(1)));
      await fromBeforeTheAllowance(original);
      await adapt(teacherId, "second", allowanceOf(1, allowanceStarted));

      await expect(
        startOver(original, teacherId, allowanceOf(1, allowanceStarted)),
      ).resolves.toEqual({
        outcome: "usageLimitReached",
      });
      const [kept] = await getDatabaseClient()
        .select({ abandonedAt: adaptations.abandonedAt })
        .from(adaptations)
        .where(eq(adaptations.id, original.adaptationId));
      expect(kept?.abandonedAt).toBeNull();
    });

    it("gives the last use to only one of several concurrent requests", async () => {
      const teacherId = `integration-${randomUUID()}`;
      const lessonSlugs = ["first", "second", "third", "fourth"];
      // Opens the pool's connections first, so the requests overlap rather than queue
      // behind connection set-up.
      await Promise.all(
        lessonSlugs.map(() => getDatabaseClient().execute(sql`select pg_sleep(0.05)`)),
      );

      const results = await Promise.all(
        lessonSlugs.map((lessonSlug) => adapt(teacherId, lessonSlug, allowanceOf(1))),
      );

      expect(results.filter(({ outcome }) => outcome === "created")).toHaveLength(1);
    });
  });
});
