import { setErrorReporter } from "@oaknational/resource-adapter-logger";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type {
  WorksheetScaffoldingDependencies,
  WorksheetScaffoldingServiceRepository,
} from "./dependencies";
import { openWorksheetScaffolding } from "./entry-service";

import {
  acceptWorksheetScaffoldingReview,
  enqueueSuggestionApplication,
  enqueueWorksheetScaffoldingRetrySuggestions,
  enqueueWorksheetScaffoldingRetryTransformation,
  getWorksheetScaffoldingState,
  enqueueWorksheetScaffoldingRemoval,
  enqueueWorksheetScaffoldingDismissal,
  undoWorksheetScaffoldingReview,
} from "./service";
import {
  ADAPTATION_ID,
  DOCUMENT_ID,
  JOB_ID,
  SUGGESTION_ID,
  TRANSFORMATION_ID,
  ATTEMPT_ID,
  NEXT_DOCUMENT_ID,
  REQUEST_ID,
  lesson,
  loadWorksheet,
  pendingReview,
  head,
  storedSuggestion,
  repositoryDefaults,
  generateJob,
  retryJob,
  storedAttempt,
  storedDocument,
  teacher,
} from "./test-doubles";
import type { StoredAttempt } from "./repository";
import { ConcurrencyConflictError } from "../jobs/job-repository";
import type { TeacherAccess } from "../teacher-access/access";
import { withoutSupportLevels } from "../transformations/narrowing";
import { transformationDefinitions } from "../transformations/registry";
import {
  getResourceNodesByType,
  CONTRIBUTION_EXTENSION_KEY,
  type ResourceDocument,
} from "@oaknational/resource-document";

let worksheet: ResourceDocument;

const sourceLocator = {
  source: "oak",
  lessonSlug: lesson.lessonSlug,
  programmeSlug: lesson.programmeSlug,
  resourceType: "worksheet",
} as const;

beforeAll(async () => {
  worksheet = await loadWorksheet();
});

function stubRepository(
  overrides: Partial<WorksheetScaffoldingServiceRepository> = {},
): WorksheetScaffoldingServiceRepository {
  const doubles = Object.fromEntries(
    Object.entries(repositoryDefaults()).map(([name, result]) => [
      name,
      vi.fn().mockResolvedValue(result),
    ]),
  );
  return {
    ...doubles,
    ...overrides,
  } as unknown as WorksheetScaffoldingServiceRepository;
}

function accessResolving(access: TeacherAccess, refreshed: TeacherAccess = access) {
  return {
    recheck: vi.fn().mockResolvedValue(refreshed),
    resolve: vi.fn().mockResolvedValue(access),
  };
}

function stubDependencies(
  overrides: Partial<WorksheetScaffoldingDependencies> = {},
): WorksheetScaffoldingDependencies {
  return {
    access: accessResolving({
      onboarded: true,
      termsAccepted: true,
      tier: "full",
      inCopyrightRegion: true,
    }),
    adaptedResourcesPerMonth: () => 3,
    adaptedResourcesSince: vi.fn().mockResolvedValue([]),
    enqueue: vi.fn().mockResolvedValue({ job: generateJob(), outcome: "enqueued" }),
    getLatestJob: vi.fn().mockResolvedValue(null),
    now: () => new Date("2026-10-12T10:00:00.000Z"),
    resumableCutoff: () => new Date("2026-01-01T00:00:00.000Z"),
    admitToCapability: vi
      .fn()
      .mockResolvedValue({ outcome: "admitted", locator: sourceLocator }),
    readSourceDocument: vi.fn().mockResolvedValue(worksheet),
    repository: stubRepository(),
    ...overrides,
  } as unknown as WorksheetScaffoldingDependencies;
}

describe("the monthly allowance when opening worksheet scaffolding", () => {
  const limitReached = { outcome: "usageLimitReached" } as const;
  const adaptedResources = (count: number) =>
    vi.fn().mockResolvedValue(
      Array.from({ length: count }, (_, index) => ({
        capabilityId: "worksheetScaffolding",
        lessonSlug: `lesson-${index}`,
        programmeSlug: "programme",
      })),
    );

  it("is unlimited for a teacher with full access", async () => {
    const repository = stubRepository();

    await openWorksheetScaffolding(
      { lesson },
      teacher,
      stubDependencies({ repository }),
    );

    expect(repository.createAdaptationWithSourceDocument).toHaveBeenCalledWith(
      expect.objectContaining({ allowance: "unlimited" }),
    );
  });

  it("counts a limited teacher's adaptations from the start of the UK month", async () => {
    const repository = stubRepository();

    await openWorksheetScaffolding(
      { lesson, spendConfirmed: true },
      teacher,
      stubDependencies({
        access: accessResolving({
          onboarded: true,
          termsAccepted: true,
          tier: "limited",
          inCopyrightRegion: true,
        }),
        repository,
      }),
    );

    expect(repository.createAdaptationWithSourceDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        allowance: { limit: 3, since: new Date("2026-09-30T23:00:00.000Z") },
      }),
    );
  });

  it("refuses until the next UK month once the allowance is used", async () => {
    using warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const report = vi.fn();
    setErrorReporter(report);
    const repository = stubRepository({
      createAdaptationWithSourceDocument: vi.fn().mockResolvedValue(limitReached),
    });
    const dependencies = stubDependencies({
      access: accessResolving({
        onboarded: true,
        termsAccepted: true,
        tier: "limited",
        inCopyrightRegion: true,
      }),
      adaptedResourcesSince: adaptedResources(3),
      repository,
    });

    await expect(
      openWorksheetScaffolding({ lesson }, teacher, dependencies),
    ).resolves.toEqual({
      allowance: {
        limit: 3,
        remaining: 0,
        resetsAt: "2026-11-01T00:00:00.000Z",
        tier: "limited",
      },
      outcome: "usageLimitReached",
      usageLimit: {
        kind: "adapted_resources_month",
        retryAt: "2026-11-01T00:00:00.000Z",
      },
    });
    expect(dependencies.enqueue).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith("Usage limit reached", {
      limitKind: "adapted_resources_month",
      retryAt: "2026-11-01T00:00:00.000Z",
    });
    expect(report).not.toHaveBeenCalled();
  });

  it("reports the allowance left after the new adaptation", async () => {
    const repository = stubRepository();
    const dependencies = stubDependencies({
      access: accessResolving({
        onboarded: true,
        termsAccepted: true,
        tier: "limited",
        inCopyrightRegion: true,
      }),
      adaptedResourcesSince: adaptedResources(1),
      repository,
    });

    await expect(
      openWorksheetScaffolding({ lesson, spendConfirmed: true }, teacher, dependencies),
    ).resolves.toMatchObject({
      allowance: { limit: 3, remaining: 2, tier: "limited" },
      outcome: "opened",
    });
    expect(
      vi.mocked(dependencies.adaptedResourcesSince).mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      vi.mocked(repository.createAdaptationWithSourceDocument).mock
        .invocationCallOrder[0] ?? Infinity,
    );
  });

  describe("asking before an open spends an adaptation", () => {
    const limited = accessResolving({
      onboarded: true,
      termsAccepted: true,
      tier: "limited",
      inCopyrightRegion: true,
    });
    const countedThisMonth = vi.fn().mockResolvedValue([
      {
        capabilityId: "worksheetScaffolding",
        lessonSlug: lesson.lessonSlug,
        programmeSlug: lesson.programmeSlug,
      },
    ]);
    const earlierWork = {
      id: ADAPTATION_ID,
      pendingScaffoldCount: 0,
      scaffoldCount: 1,
      updatedAt: new Date("2026-09-28T09:00:00.000Z"),
    };
    const replacing = { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID };

    it("asks before anything is read or spent", async () => {
      const repository = stubRepository();
      const dependencies = stubDependencies({
        access: limited,
        adaptedResourcesSince: adaptedResources(1),
        repository,
      });

      await expect(
        openWorksheetScaffolding({ lesson }, teacher, dependencies),
      ).resolves.toEqual({
        allowance: {
          limit: 3,
          remaining: 2,
          resetsAt: "2026-11-01T00:00:00.000Z",
          tier: "limited",
        },
        outcome: "needsSpendConfirmation",
      });
      expect(dependencies.readSourceDocument).not.toHaveBeenCalled();
      expect(repository.createAdaptationWithSourceDocument).not.toHaveBeenCalled();
    });

    it("asks before starting again on work not counted this month", async () => {
      const repository = stubRepository();

      await expect(
        openWorksheetScaffolding(
          { lesson, replacing },
          teacher,
          stubDependencies({ access: limited, repository }),
        ),
      ).resolves.toMatchObject({ outcome: "needsSpendConfirmation" });
      expect(repository.replaceAdaptationWithSourceDocument).not.toHaveBeenCalled();
    });

    it("does not ask when the resource is already counted this month", async () => {
      const dependencies = stubDependencies({
        access: limited,
        adaptedResourcesSince: countedThisMonth,
      });

      await expect(
        openWorksheetScaffolding({ lesson }, teacher, dependencies),
      ).resolves.toMatchObject({ outcome: "opened" });
      await expect(
        openWorksheetScaffolding({ lesson, replacing }, teacher, dependencies),
      ).resolves.toMatchObject({ outcome: "opened" });
    });

    it("opens a resource counted this month with none left", async () => {
      const dependencies = stubDependencies({
        access: limited,
        adaptedResourcesSince: vi.fn().mockResolvedValue([
          {
            capabilityId: "worksheetScaffolding",
            lessonSlug: lesson.lessonSlug,
            programmeSlug: lesson.programmeSlug,
          },
          { capabilityId: "worksheetScaffolding", lessonSlug: "a", programmeSlug: "p" },
          { capabilityId: "worksheetScaffolding", lessonSlug: "b", programmeSlug: "p" },
        ]),
      });

      await expect(
        openWorksheetScaffolding({ lesson }, teacher, dependencies),
      ).resolves.toMatchObject({
        allowance: { remaining: 0 },
        outcome: "opened",
      });
    });

    it("offers earlier-month work back without asking", async () => {
      const repository = stubRepository({
        findResumableAdaptation: vi.fn().mockResolvedValue(earlierWork),
      });

      await expect(
        openWorksheetScaffolding(
          { lesson },
          teacher,
          stubDependencies({ access: limited, repository }),
        ),
      ).resolves.toMatchObject({ outcome: "resumable" });
    });
  });

  it("admits a teacher granted full access since their cached lookup", async () => {
    const repository = stubRepository({
      createAdaptationWithSourceDocument: vi
        .fn()
        .mockResolvedValueOnce(limitReached)
        .mockResolvedValueOnce(repositoryDefaults().createAdaptationWithSourceDocument),
    });
    const dependencies = stubDependencies({
      access: accessResolving(
        {
          onboarded: true,
          termsAccepted: true,
          tier: "limited",
          inCopyrightRegion: true,
        },
        { onboarded: true, termsAccepted: true, tier: "full", inCopyrightRegion: true },
      ),
      repository,
    });

    await expect(
      openWorksheetScaffolding({ lesson }, teacher, dependencies),
    ).resolves.toMatchObject({ outcome: "opened" });
    expect(repository.createAdaptationWithSourceDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({ allowance: "unlimited" }),
    );
  });
});

describe("opening worksheet scaffolding", () => {
  it("declines a lesson the teacher cannot adapt", async () => {
    const dependencies = stubDependencies({
      admitToCapability: vi.fn().mockResolvedValue({ outcome: "unavailable" }),
    });

    await expect(
      openWorksheetScaffolding({ lesson }, teacher, dependencies),
    ).resolves.toBeNull();
    expect(dependencies.readSourceDocument).not.toHaveBeenCalled();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it.each(["needsSetup", "needsTerms", "modelInvocationPaused"] as const)(
    "returns %s instead of resuming, reopening or starting work",
    async (outcome) => {
      const repository = stubRepository({
        findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
        findResumableAdaptation: vi.fn().mockResolvedValue({
          id: ADAPTATION_ID,
          pendingScaffoldCount: 1,
          scaffoldCount: 2,
          updatedAt: new Date("2026-02-03T09:00:00.000Z"),
        }),
      });
      const dependencies = stubDependencies({
        admitToCapability: vi.fn().mockResolvedValue({ outcome }),
        repository,
      });

      await expect(
        openWorksheetScaffolding({ lesson }, teacher, dependencies),
      ).resolves.toEqual({ outcome });
      expect(dependencies.access.resolve).not.toHaveBeenCalled();
      expect(dependencies.access.recheck).not.toHaveBeenCalled();
      expect(dependencies.adaptedResourcesSince).not.toHaveBeenCalled();
      expect(repository.findResumableAdaptation).not.toHaveBeenCalled();
      expect(repository.findReopenableAdaptation).not.toHaveBeenCalled();
      expect(dependencies.readSourceDocument).not.toHaveBeenCalled();
      expect(dependencies.enqueue).not.toHaveBeenCalled();
    },
  );

  describe("while model invocation is paused", () => {
    const paused = () =>
      vi.fn().mockResolvedValue({ outcome: "modelInvocationPaused" });

    it("keeps the worksheet a teacher asked to start again", async () => {
      const repository = stubRepository();
      const dependencies = stubDependencies({
        admitToCapability: paused(),
        enqueue: vi.fn().mockResolvedValue({ outcome: "modelInvocationPaused" }),
        repository,
      });

      await expect(
        openWorksheetScaffolding(
          { lesson, replacing: { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID } },
          teacher,
          dependencies,
        ),
      ).resolves.toMatchObject({
        outcome: "reopened",
        state: {
          adaptationId: ADAPTATION_ID,
          modelWorkBlocked: { kind: "model_invocation_paused" },
        },
      });
      expect(repository.replaceAdaptationWithSourceDocument).not.toHaveBeenCalled();
      expect(dependencies.readSourceDocument).not.toHaveBeenCalled();
    });

    it("reports the pause without spending a confirmed adaptation", async () => {
      const dependencies = stubDependencies({ admitToCapability: paused() });

      await expect(
        openWorksheetScaffolding(
          { lesson, spendConfirmed: true },
          teacher,
          dependencies,
        ),
      ).resolves.toEqual({ outcome: "modelInvocationPaused" });
      expect(dependencies.enqueue).not.toHaveBeenCalled();
      expect(
        dependencies.repository.createAdaptationWithSourceDocument,
      ).not.toHaveBeenCalled();
    });
  });

  it("neither resumes nor reopens work on a lesson that is no longer eligible", async () => {
    const repository = stubRepository({
      findResumableAdaptation: vi.fn().mockResolvedValue({
        id: ADAPTATION_ID,
        pendingScaffoldCount: 1,
        scaffoldCount: 2,
        updatedAt: new Date("2026-02-03T09:00:00.000Z"),
      }),
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
    });
    const dependencies = stubDependencies({
      admitToCapability: vi.fn().mockResolvedValue({ outcome: "unavailable" }),
      repository,
    });

    await expect(
      openWorksheetScaffolding({ lesson }, teacher, dependencies),
    ).resolves.toBeNull();
    expect(repository.findResumableAdaptation).not.toHaveBeenCalled();
    expect(repository.findReopenableAdaptation).not.toHaveBeenCalled();
    expect(dependencies.readSourceDocument).not.toHaveBeenCalled();
  });

  it("offers unfinished work even when the current extraction cannot be read", async () => {
    const repository = stubRepository({
      findResumableAdaptation: vi.fn().mockResolvedValue({
        id: ADAPTATION_ID,
        pendingScaffoldCount: 1,
        scaffoldCount: 2,
        updatedAt: new Date("2026-02-03T09:00:00.000Z"),
      }),
    });
    const dependencies = stubDependencies({
      repository,
      readSourceDocument: vi.fn().mockRejectedValue(new Error("Unreadable extraction")),
    });

    await expect(
      openWorksheetScaffolding({ lesson }, teacher, dependencies),
    ).resolves.toEqual({
      allowance: { tier: "full" },
      outcome: "resumable",
      resumable: {
        adaptationId: ADAPTATION_ID,
        pendingScaffoldCount: 1,
        scaffoldCount: 2,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    });
    expect(repository.createAdaptationWithSourceDocument).not.toHaveBeenCalled();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
    expect(dependencies.admitToCapability).toHaveBeenCalledWith(
      { capabilityId: "worksheetScaffolding", lesson },
      teacher,
    );
    expect(dependencies.readSourceDocument).not.toHaveBeenCalled();
  });

  it("looks for resumable work as this teacher on this lesson and capability", async () => {
    const repository = stubRepository();
    const dependencies = stubDependencies({ repository });

    await openWorksheetScaffolding({ lesson }, teacher, dependencies);

    expect(repository.findResumableAdaptation).toHaveBeenCalledWith(
      expect.objectContaining({
        capabilityId: "worksheetScaffolding",
        lesson,
        teacherId: teacher.teacherId,
      }),
    );
  });

  it("atomically replaces the declined adaptation", async () => {
    const repository = stubRepository({
      findResumableAdaptation: vi.fn().mockResolvedValue({
        id: ADAPTATION_ID,
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: new Date("2026-02-03T09:00:00.000Z"),
      }),
    });
    const dependencies = stubDependencies({ repository });

    const entry = await openWorksheetScaffolding(
      {
        lesson,
        replacing: { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID },
      },
      teacher,
      dependencies,
    );

    expect(repository.replaceAdaptationWithSourceDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        replacingAdaptationId: ADAPTATION_ID,
        replacementRequestId: REQUEST_ID,
        teacherId: teacher.teacherId,
      }),
    );
    expect(repository.createAdaptationWithSourceDocument).not.toHaveBeenCalled();
    expect(repository.findResumableAdaptation).not.toHaveBeenCalled();
    expect(entry).toMatchObject({ outcome: "opened" });
  });

  it("does not replace the old work when the new worksheet cannot be read", async () => {
    const repository = stubRepository();
    const dependencies = stubDependencies({
      readSourceDocument: vi.fn().mockRejectedValue(new Error("Unreadable extraction")),
      repository,
    });

    await expect(
      openWorksheetScaffolding(
        {
          lesson,
          replacing: { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID },
        },
        teacher,
        dependencies,
      ),
    ).rejects.toThrow("Unreadable extraction");
    expect(repository.replaceAdaptationWithSourceDocument).not.toHaveBeenCalled();
  });

  it("stores the worksheet and asks for suggestions on the capability's flow", async () => {
    const dependencies = stubDependencies();

    const entry = await openWorksheetScaffolding({ lesson }, teacher, dependencies);

    expect(entry).toMatchObject({ outcome: "opened" });
    expect(dependencies.admitToCapability).toHaveBeenCalledTimes(1);
    expect(dependencies.readSourceDocument).toHaveBeenCalledExactlyOnceWith(
      sourceLocator,
    );
    expect(dependencies.enqueue).toHaveBeenCalledWith({
      concurrencyKey: `adaptation:${ADAPTATION_ID}:head:${DOCUMENT_ID}`,
      idempotencyKey: `suggest:${DOCUMENT_ID}`,
      input: {
        adaptationId: ADAPTATION_ID,
        flowId: "worksheet-scaffolding",
        resourceDocumentId: DOCUMENT_ID,
      },
      kind: "suggestions.generate",
      teacherId: teacher.teacherId,
    });
  });

  it("reopens stored suggestions even when the current extraction cannot be read", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
      listOpenSuggestions: vi.fn().mockResolvedValue([storedSuggestion()]),
    });
    const dependencies = stubDependencies({
      repository,
      readSourceDocument: vi.fn().mockRejectedValue(new Error("Unreadable extraction")),
    });

    const entry = await openWorksheetScaffolding({ lesson }, teacher, dependencies);

    expect(entry).toMatchObject({
      outcome: "reopened",
      state: { adaptationId: ADAPTATION_ID, suggestions: [{ id: SUGGESTION_ID }] },
    });
    expect(dependencies.readSourceDocument).not.toHaveBeenCalled();
    expect(repository.createAdaptationWithSourceDocument).not.toHaveBeenCalled();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("reopens a suggestion run still in flight rather than starting another", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
    });
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(generateJob({ status: "running" })),
      repository,
    });

    const entry = await openWorksheetScaffolding({ lesson }, teacher, dependencies);

    expect(entry).toMatchObject({ outcome: "reopened" });
    expect(repository.createAdaptationWithSourceDocument).not.toHaveBeenCalled();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("reopens stored suggestions after an application failure", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
      listOpenSuggestions: vi.fn().mockResolvedValue([storedSuggestion()]),
    });
    const dependencies = stubDependencies({
      getLatestJob: vi
        .fn()
        .mockImplementation((_key, kinds: readonly string[]) =>
          Promise.resolve(
            kinds.length === 1
              ? generateJob({ status: "succeeded" })
              : generateJob({ kind: "suggestions.apply", status: "failed" }),
          ),
        ),
      repository,
    });

    await expect(
      openWorksheetScaffolding({ lesson }, teacher, dependencies),
    ).resolves.toMatchObject({
      outcome: "reopened",
      state: {
        adaptationId: ADAPTATION_ID,
        job: { kind: "suggestions.apply", status: "failed" },
        suggestions: [{ id: SUGGESTION_ID }],
      },
    });
    expect(repository.createAdaptationWithSourceDocument).not.toHaveBeenCalled();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("reopens stored suggestions after a generation retry fails", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
      listOpenSuggestions: vi.fn().mockResolvedValue([storedSuggestion()]),
    });
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(generateJob({ status: "failed" })),
      repository,
    });

    await expect(
      openWorksheetScaffolding({ lesson }, teacher, dependencies),
    ).resolves.toMatchObject({
      outcome: "reopened",
      state: {
        adaptationId: ADAPTATION_ID,
        job: { kind: "suggestions.generate", status: "failed" },
        suggestions: [{ id: SUGGESTION_ID }],
      },
    });
    expect(repository.createAdaptationWithSourceDocument).not.toHaveBeenCalled();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("starts a new adaptation when a failed application left no suggestions", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
    });
    const dependencies = stubDependencies({
      getLatestJob: vi
        .fn()
        .mockImplementation((_key, kinds: readonly string[]) =>
          Promise.resolve(
            kinds.length === 1
              ? generateJob({ status: "succeeded" })
              : generateJob({ kind: "suggestions.apply", status: "failed" }),
          ),
        ),
      repository,
    });

    const entry = await openWorksheetScaffolding({ lesson }, teacher, dependencies);

    expect(entry).toMatchObject({ outcome: "opened" });
    expect(repository.createAdaptationWithSourceDocument).toHaveBeenCalled();
  });

  it("starts a new adaptation rather than reopening a failed suggestion run", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
    });
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(generateJob({ status: "failed" })),
      repository,
    });

    const entry = await openWorksheetScaffolding({ lesson }, teacher, dependencies);

    expect(entry).toMatchObject({ outcome: "opened" });
    expect(repository.createAdaptationWithSourceDocument).toHaveBeenCalled();
  });

  it("offers scaffolded work back before reopening anything", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
      findResumableAdaptation: vi.fn().mockResolvedValue({
        id: ADAPTATION_ID,
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: new Date("2026-02-03T09:00:00.000Z"),
      }),
    });

    const entry = await openWorksheetScaffolding(
      { lesson },
      teacher,
      stubDependencies({ repository }),
    );

    expect(entry).toMatchObject({ outcome: "resumable" });
    expect(repository.findReopenableAdaptation).not.toHaveBeenCalled();
  });

  it("does not reopen anything when the teacher starts again", async () => {
    const repository = stubRepository({
      findReopenableAdaptation: vi.fn().mockResolvedValue({ id: ADAPTATION_ID }),
    });

    await openWorksheetScaffolding(
      { lesson, replacing: { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID } },
      teacher,
      stubDependencies({ repository }),
    );

    expect(repository.findReopenableAdaptation).not.toHaveBeenCalled();
  });
});

describe("reading worksheet scaffolding state", () => {
  it("scopes the adaptation to the teacher asking for it", async () => {
    const dependencies = stubDependencies();

    await getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies);

    expect(dependencies.repository.getAdaptationHead).toHaveBeenCalledWith(
      ADAPTATION_ID,
      teacher.teacherId,
    );
    expect(dependencies.getLatestJob).toHaveBeenCalledWith(
      `adaptation:${ADAPTATION_ID}:head:${DOCUMENT_ID}`,
      [
        "suggestions.apply",
        "suggestions.generate",
        "transformations.remove",
        "transformations.retry",
        "transformations.dismiss",
      ],
    );
  });

  it("names each scaffold in the document whose kind has a name", async () => {
    const scaffold = (
      contributionId: string,
      kind?: string,
    ): ResourceDocument["content"][number] => ({
      id: contributionId,
      type: "section",
      extensions: {
        [CONTRIBUTION_EXTENSION_KEY]: contributionId,
        ...(kind === undefined ? {} : { "oak:transformation-kind": kind }),
      },
      children: [],
    });
    const document: ResourceDocument = {
      ...worksheet,
      content: [
        ...worksheet.content,
        scaffold("bank", "scaffold-add-word-bank"),
        scaffold("unregistered", "scaffold-no-longer-defined"),
        scaffold("unattributed"),
      ],
    };
    const dependencies = stubDependencies({
      repository: stubRepository({
        getAdaptationHead: vi.fn().mockResolvedValue(head(DOCUMENT_ID, document)),
      }),
    });

    const state = await getWorksheetScaffoldingState(
      ADAPTATION_ID,
      teacher,
      dependencies,
    );

    expect(state?.scaffoldNames).toEqual({ bank: "Vocabulary bank" });
  });

  it("labels an offer with its registered transformation", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        listOpenSuggestions: vi.fn().mockResolvedValue([storedSuggestion()]),
      }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      suggestions: [
        {
          id: SUGGESTION_ID,
          inputs: transformationDefinitions["scaffold-add-word-bank"].inputs,
          label: "Add a word bank",
        },
      ],
    });
  });

  it("omits inputs when the suggestion offered no choice", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        listOpenSuggestions: vi
          .fn()
          .mockResolvedValue([
            storedSuggestion({ inputs: [], kind: "identity", params: {} }),
          ]),
      }),
    });

    const state = await getWorksheetScaffoldingState(
      ADAPTATION_ID,
      teacher,
      dependencies,
    );

    expect(state?.suggestions[0]).not.toHaveProperty("inputs");
  });

  it("ignores a job whose kind this workflow does not own", async () => {
    const dependencies = stubDependencies({
      getLatestJob: vi
        .fn()
        .mockResolvedValue({ id: JOB_ID, kind: "test.echo", status: "queued" }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({ job: null });
  });

  it("asks for suggestions for a head that has never had a run", async () => {
    const dependencies = stubDependencies();

    await getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies);

    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: `suggest:${DOCUMENT_ID}` }),
    );
  });

  it("asks for suggestions after a scaffold removal changes the worksheet", async () => {
    const dependencies = stubDependencies({
      getLatestJob: vi
        .fn()
        .mockResolvedValueOnce({
          failureMessage: null,
          id: JOB_ID,
          kind: "transformations.remove",
          status: "succeeded",
        })
        .mockResolvedValue(null),
    });

    await getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies);

    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: `suggest:${DOCUMENT_ID}` }),
    );
  });

  it("waits rather than asking again while a run is in flight", async () => {
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue({
        failureMessage: null,
        id: JOB_ID,
        kind: "suggestions.generate",
        status: "running",
      }),
    });

    await getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies);

    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("returns a failed scaffold application instead of an older suggestion run", async () => {
    const failedApplication = {
      failureMessage: "The transformation could not be applied.",
      id: JOB_ID,
      kind: "suggestions.apply",
      status: "failed",
    } as const;
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(failedApplication),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({ job: failedApplication });
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("keeps a failed retry visible while its original result is still pending", async () => {
    const failedRetry = retryJob({
      failureMessage: "The retry could not be applied.",
      status: "failed",
    });
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(failedRetry),
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      job: {
        failureMessage: failedRetry.failureMessage,
        id: failedRetry.id,
        kind: failedRetry.kind,
        status: failedRetry.status,
      },
    });
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("does not ask again when a completed run found nothing to suggest", async () => {
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue({
        failureMessage: null,
        id: JOB_ID,
        kind: "suggestions.generate",
        status: "succeeded",
      }),
    });

    await getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies);

    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("leaves an offered scaffold alone rather than asking for more", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        listOpenSuggestions: vi.fn().mockResolvedValue([storedSuggestion()]),
      }),
    });

    await getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies);

    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("returns one pending review and waits for the teacher's decision", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      pendingReview: {
        attemptId: ATTEMPT_ID,
        contributionId: TRANSFORMATION_ID,
        kind: "scaffold-add-word-bank",
        label: "Add a word bank",
        reason: "This question depends on recalling several topic words.",
        supportLevel: "low",
      },
    });
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });
});

describe("reading moderation results", () => {
  const applyJob = (status: "failed" | "succeeded") =>
    ({
      failureMessage: status === "failed" ? "The background job failed." : null,
      id: JOB_ID,
      kind: "suggestions.apply",
      status,
    }) as const;

  const withheldAttempt = (overrides: Partial<StoredAttempt> = {}) => ({
    attempt: storedAttempt({
      completedAt: new Date("2026-02-03T09:01:00.000Z"),
      moderationCategories: ["n/self-harm-suicide"],
      moderationResult: "highly-sensitive",
      ...overrides,
    }),
    transformation: pendingReview().transformation,
  });

  it("names the areas a guidance result asks the teacher to check", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(
          pendingReview({
            attempt: {
              moderationCategories: ["p/practical-activities", "x/new-code"],
              moderationResult: "guidance-required",
            },
          }),
        ),
      }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      pendingReview: {
        contentGuidance: [
          {
            category: "p/practical-activities",
            label: "Practical equipment and activities",
          },
          { category: "x/new-code", label: "Other content guidance" },
        ],
      },
    });
  });

  it("reports no guidance for a scaffold that passed", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(
          pendingReview({
            attempt: { moderationCategories: [], moderationResult: "safe" },
          }),
        ),
      }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      pendingReview: { contentGuidance: [] },
      withheld: null,
    });
  });

  it("reports the latest scaffold moderation withheld, at its target", async () => {
    const getAdaptationAttempt = vi.fn().mockResolvedValue(withheldAttempt());
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(applyJob("succeeded")),
      repository: stubRepository({ getAdaptationAttempt }),
    });

    const state = await getWorksheetScaffoldingState(
      ADAPTATION_ID,
      teacher,
      dependencies,
    );

    expect(getAdaptationAttempt).toHaveBeenCalledWith(ADAPTATION_ID, { jobId: JOB_ID });
    expect(state?.withheld).toEqual({
      attemptId: ATTEMPT_ID,
      kind: pendingReview().transformation.kind,
      moderationCategories: ["n/self-harm-suicide"],
      safetyResult: "highly-sensitive",
      targetBlockId: pendingReview().transformation.targetBlockId,
    });
  });

  it("reports nothing withheld once another kind of job is the latest", async () => {
    const getAdaptationAttempt = vi.fn().mockResolvedValue(withheldAttempt());
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(generateJob({ status: "succeeded" })),
      repository: stubRepository({ getAdaptationAttempt }),
    });

    const state = await getWorksheetScaffoldingState(
      ADAPTATION_ID,
      teacher,
      dependencies,
    );

    expect(state?.withheld).toBeNull();
    expect(getAdaptationAttempt).not.toHaveBeenCalled();
  });

  it("offers the attempt of a failed application for a retry", async () => {
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(applyJob("failed")),
      repository: stubRepository({
        getAdaptationAttempt: vi
          .fn()
          .mockResolvedValue({ ...withheldAttempt(), attempt: storedAttempt() }),
      }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      job: { attemptId: ATTEMPT_ID, kind: "suggestions.apply", status: "failed" },
      withheld: null,
    });
  });

  describe("after a retry of a scaffold that never landed fails", () => {
    const RETRY_ATTEMPT_ID = "99999999-9999-4999-8999-999999999999";
    const failedRetry = retryJob({
      failureMessage: "The background job failed while executing.",
      status: "failed",
    });
    const latestJobs = vi.fn((_: string, kinds: readonly string[]) =>
      Promise.resolve(
        kinds.length === 1 ? generateJob({ status: "succeeded" }) : failedRetry,
      ),
    );
    const retryAttempts = vi.fn(
      (_: string, by: { attemptId: string } | { jobId: string }) =>
        Promise.resolve({
          ...withheldAttempt(),
          attempt: storedAttempt({ id: "jobId" in by ? RETRY_ATTEMPT_ID : ATTEMPT_ID }),
        }),
    );

    it("keeps the failure and its Try again while the scaffold starts from the head", async () => {
      const dependencies = stubDependencies({
        getLatestJob: latestJobs,
        repository: stubRepository({ getAdaptationAttempt: retryAttempts }),
      });

      await expect(
        getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
      ).resolves.toMatchObject({
        job: {
          attemptId: RETRY_ATTEMPT_ID,
          id: failedRetry.id,
          kind: "transformations.retry",
          status: "failed",
        },
        withheld: null,
      });
    });

    it("hides the failure once the scaffold no longer starts from the head", async () => {
      const dependencies = stubDependencies({
        getLatestJob: latestJobs,
        repository: stubRepository({
          getAdaptationAttempt: retryAttempts,
          getPrimaryTransformationInput: vi
            .fn()
            .mockResolvedValue(storedDocument(NEXT_DOCUMENT_ID)),
        }),
      });

      const state = await getWorksheetScaffoldingState(
        ADAPTATION_ID,
        teacher,
        dependencies,
      );

      expect(state?.job).toMatchObject({
        kind: "suggestions.generate",
        status: "succeeded",
      });
      expect(state?.job).not.toHaveProperty("attemptId");
    });
  });

  describe("retrying", () => {
    const retry = (dependencies: WorksheetScaffoldingDependencies) =>
      enqueueWorksheetScaffoldingRetryTransformation(
        { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID, requestId: REQUEST_ID },
        teacher,
        dependencies,
      );

    it.each([
      ["a withheld scaffold", "succeeded", withheldAttempt()],
      [
        "a failed application",
        "failed",
        { ...withheldAttempt(), attempt: storedAttempt() },
      ],
    ] as const)(
      "queues a retry of %s on the current head",
      async (_, status, found) => {
        const dependencies = stubDependencies({
          getLatestJob: vi.fn().mockResolvedValue(applyJob(status)),
          repository: stubRepository({
            getAdaptationAttempt: vi.fn().mockResolvedValue(found),
          }),
        });

        await retry(dependencies);

        expect(dependencies.enqueue).toHaveBeenCalledWith(
          expect.objectContaining({
            input: expect.objectContaining({
              attemptId: ATTEMPT_ID,
              resourceDocumentId: DOCUMENT_ID,
            }),
            kind: "transformations.retry",
          }),
        );
      },
    );

    it.each([
      ["a scaffold that passed", "succeeded", { moderationResult: "safe" } as const],
      ["a later attempt", "failed", { id: "88888888-8888-4888-8888-888888888888" }],
    ] as const)("refuses to retry %s", async (_, status, overrides) => {
      const dependencies = stubDependencies({
        getLatestJob: vi.fn().mockResolvedValue(applyJob(status)),
        repository: stubRepository({
          getAdaptationAttempt: vi.fn().mockResolvedValue(withheldAttempt(overrides)),
        }),
      });

      await expect(retry(dependencies)).resolves.toBeNull();
      expect(dependencies.enqueue).not.toHaveBeenCalled();
    });

    it("refuses to retry a scaffold that no longer starts from the head", async () => {
      const dependencies = stubDependencies({
        getLatestJob: vi.fn().mockResolvedValue(applyJob("failed")),
        repository: stubRepository({
          getAdaptationAttempt: vi
            .fn()
            .mockResolvedValue({ ...withheldAttempt(), attempt: storedAttempt() }),
          getPrimaryTransformationInput: vi
            .fn()
            .mockResolvedValue(storedDocument(NEXT_DOCUMENT_ID)),
        }),
      });

      await expect(retry(dependencies)).resolves.toBeNull();
      expect(dependencies.enqueue).not.toHaveBeenCalled();
    });
  });
});

describe("accepting a suggestion", () => {
  it("declines an adaptation the teacher does not own", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getAdaptationHead: vi.fn().mockResolvedValue(null),
      }),
    });

    await expect(
      enqueueSuggestionApplication(
        { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("declines an offer that is gone or already accepted", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getOpenSuggestion: vi.fn().mockResolvedValue(null),
      }),
    });

    await expect(
      enqueueSuggestionApplication(
        { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("keys a reopened offer apart from the acceptance that was undone", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getOpenSuggestion: vi
          .fn()
          .mockResolvedValue(storedSuggestion({ undoCount: 1 })),
      }),
    });

    await enqueueSuggestionApplication(
      { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: expect.stringMatching(
          new RegExp(`^apply:${SUGGESTION_ID}:1:[\\w-]{16}$`),
        ),
      }),
    );
  });

  it("keys the job on the offer, so a repeated request is the same work", async () => {
    const dependencies = stubDependencies();

    await enqueueSuggestionApplication(
      { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        concurrencyKey: `adaptation:${ADAPTATION_ID}:head:${DOCUMENT_ID}`,
        idempotencyKey: expect.stringMatching(
          new RegExp(`^apply:${SUGGESTION_ID}:0:[\\w-]{16}$`),
        ),
        input: expect.objectContaining({ resourceDocumentId: DOCUMENT_ID }),
      }),
    );
  });

  it("keys the suggested level and the same level sent explicitly alike", async () => {
    const dependencies = stubDependencies();

    await enqueueSuggestionApplication(
      { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
      teacher,
      dependencies,
    );
    await enqueueSuggestionApplication(
      {
        adaptationId: ADAPTATION_ID,
        params: { supportLevel: "low" },
        suggestionId: SUGGESTION_ID,
      },
      teacher,
      dependencies,
    );

    const [first, second] = vi
      .mocked(dependencies.enqueue)
      .mock.calls.map(([request]) => request.idempotencyKey);
    expect(second).toBe(first);
  });

  it("does not ask for suggestions while an application is being queued", async () => {
    const dependencies = stubDependencies();

    await enqueueSuggestionApplication(
      { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledTimes(1);
  });

  it("uses the suggested parameters when no override is sent", async () => {
    const dependencies = stubDependencies();

    await enqueueSuggestionApplication(
      { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ params: { supportLevel: "low" } }),
      }),
    );
  });

  it("refuses parameters the transformation does not accept", async () => {
    const dependencies = stubDependencies();

    await expect(
      enqueueSuggestionApplication(
        {
          adaptationId: ADAPTATION_ID,
          params: { supportLevel: "enormous" },
          suggestionId: SUGGESTION_ID,
        },
        teacher,
        dependencies,
      ),
    ).rejects.toThrow();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("refuses a support level the suggestion did not offer", async () => {
    const narrowed = withoutSupportLevels(
      transformationDefinitions["scaffold-add-word-bank"],
      ["mid"],
    );
    const dependencies = stubDependencies({
      repository: stubRepository({
        getOpenSuggestion: vi
          .fn()
          .mockResolvedValue(storedSuggestion({ inputs: narrowed?.inputs })),
      }),
    });

    await expect(
      enqueueSuggestionApplication(
        {
          adaptationId: ADAPTATION_ID,
          params: { supportLevel: "mid" },
          suggestionId: SUGGESTION_ID,
        },
        teacher,
        dependencies,
      ),
    ).rejects.toThrow();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });
});

function contributedWorksheet(): ResourceDocument {
  return {
    ...worksheet,
    content: [
      ...worksheet.content,
      {
        id: "accepted-support",
        type: "paragraph" as const,
        content: [{ type: "text" as const, text: "Accepted support" }],
        extensions: { [CONTRIBUTION_EXTENSION_KEY]: TRANSFORMATION_ID },
      },
    ],
  } satisfies ResourceDocument;
}

describe("work that collides with a job already running on the head", () => {
  const collides = () =>
    vi.fn().mockRejectedValue(new ConcurrencyConflictError("already running"));

  it("reports the current state rather than failing the teacher's request", async () => {
    const dependencies = stubDependencies({
      enqueue: collides(),
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });

    await expect(
      enqueueWorksheetScaffoldingRetryTransformation(
        { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID, requestId: REQUEST_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toMatchObject({ adaptationId: ADAPTATION_ID });
  });

  it("still reads state when a generation request collides", async () => {
    const dependencies = stubDependencies({ enqueue: collides() });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({ adaptationId: ADAPTATION_ID });
  });

  it("lets any other enqueue failure surface", async () => {
    const dependencies = stubDependencies({
      enqueue: vi.fn().mockRejectedValue(new Error("the queue is unreachable")),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).rejects.toThrow("the queue is unreachable");
  });
});

describe("model work refused at a usage limit or pause", () => {
  const modelWorkBlocked = {
    kind: "model_jobs_24h",
    retryAt: "2026-02-04T09:00:00.000Z",
  } as const;
  const refuses = () =>
    vi.fn().mockResolvedValue({
      outcome: "usageLimitReached",
      usageLimit: modelWorkBlocked,
    });

  it("reports nothing refused when the work was queued", async () => {
    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, stubDependencies()),
    ).resolves.toMatchObject({ modelWorkBlocked: null });
  });

  it("returns the worksheet with the limit when suggestions are refused", async () => {
    const dependencies = stubDependencies({ enqueue: refuses() });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      modelWorkBlocked,
      document: { id: expect.any(String) },
      job: null,
    });
  });

  it("reports a refused application with the current state", async () => {
    const dependencies = stubDependencies({
      enqueue: refuses(),
      repository: stubRepository({
        listOpenSuggestions: vi.fn().mockResolvedValue([storedSuggestion()]),
      }),
    });

    await expect(
      enqueueSuggestionApplication(
        { adaptationId: ADAPTATION_ID, suggestionId: SUGGESTION_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toMatchObject({
      modelWorkBlocked,
      suggestions: [{ id: SUGGESTION_ID }],
    });
  });

  it("reports the limit when suggestions after an acceptance are refused", async () => {
    const dependencies = stubDependencies({
      enqueue: refuses(),
      repository: stubRepository({
        getPendingReview: vi
          .fn()
          .mockResolvedValueOnce(pendingReview())
          .mockResolvedValue(null),
      }),
    });

    await expect(
      acceptWorksheetScaffoldingReview(
        { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toMatchObject({ modelWorkBlocked });
  });

  it("reports a pause in place of a limit", async () => {
    const dependencies = stubDependencies({
      enqueue: vi.fn().mockResolvedValue({ outcome: "modelInvocationPaused" }),
    });

    await expect(
      getWorksheetScaffoldingState(ADAPTATION_ID, teacher, dependencies),
    ).resolves.toMatchObject({
      modelWorkBlocked: { kind: "model_invocation_paused" },
    });
  });
});

describe("reviewing an applied scaffold", () => {
  it("accepts only the attempt that produced the current head", async () => {
    const getPendingReview = vi
      .fn()
      .mockResolvedValueOnce(pendingReview())
      .mockResolvedValue(null);
    const repository = stubRepository({
      acceptPendingReview: vi.fn().mockResolvedValue(true),
      getPendingReview,
    });
    const dependencies = stubDependencies({ repository });

    await acceptWorksheetScaffoldingReview(
      { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID },
      teacher,
      dependencies,
    );

    expect(repository.acceptPendingReview).toHaveBeenCalledWith({
      adaptationId: ADAPTATION_ID,
      attemptId: ATTEMPT_ID,
      expectedHeadId: DOCUMENT_ID,
    });
    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: `suggest:${DOCUMENT_ID}`,
        kind: "suggestions.generate",
      }),
    );
  });

  it("moves undo back to the immutable input document", async () => {
    const repository = stubRepository({
      getAdaptationHead: vi
        .fn()
        .mockResolvedValueOnce(head(NEXT_DOCUMENT_ID))
        .mockResolvedValue(head(DOCUMENT_ID)),
      getPendingReview: vi
        .fn()
        .mockResolvedValueOnce(pendingReview())
        .mockResolvedValue(null),
      listOpenSuggestions: vi.fn().mockResolvedValue([storedSuggestion()]),
      undoPendingReview: vi.fn().mockResolvedValue(true),
    });
    const dependencies = stubDependencies({ repository });

    const state = await undoWorksheetScaffoldingReview(
      { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID },
      teacher,
      dependencies,
    );

    expect(repository.undoPendingReview).toHaveBeenCalledWith({
      adaptationId: ADAPTATION_ID,
      expectedHeadId: NEXT_DOCUMENT_ID,
      previousHeadId: DOCUMENT_ID,
      transformationId: TRANSFORMATION_ID,
    });
    expect(state).toMatchObject({ suggestions: [{ id: SUGGESTION_ID }] });
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("queues a retry against the pending attempt and current head", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });

    await enqueueWorksheetScaffoldingRetryTransformation(
      { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID, requestId: REQUEST_ID },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith({
      concurrencyKey: `adaptation:${ADAPTATION_ID}:head:${DOCUMENT_ID}`,
      idempotencyKey: `retry:${ATTEMPT_ID}:${REQUEST_ID}`,
      input: {
        adaptationId: ADAPTATION_ID,
        attemptId: ATTEMPT_ID,
        requestId: REQUEST_ID,
        resourceDocumentId: DOCUMENT_ID,
      },
      kind: "transformations.retry",
      teacherId: teacher.teacherId,
    });
  });

  it("uses a fresh request identifier for each deliberate retry", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });
    const anotherRequestId = "99999999-9999-4999-8999-999999999999";

    await enqueueWorksheetScaffoldingRetryTransformation(
      { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID, requestId: REQUEST_ID },
      teacher,
      dependencies,
    );
    await enqueueWorksheetScaffoldingRetryTransformation(
      {
        adaptationId: ADAPTATION_ID,
        attemptId: ATTEMPT_ID,
        requestId: anotherRequestId,
      },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        idempotencyKey: `retry:${ATTEMPT_ID}:${REQUEST_ID}`,
      }),
    );
    expect(dependencies.enqueue).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        idempotencyKey: `retry:${ATTEMPT_ID}:${anotherRequestId}`,
      }),
    );
  });

  it("lets acceptance supersede a failed retry and requests fresh suggestions", async () => {
    const failedRetry = retryJob({
      failureMessage: "The retry could not be applied.",
      status: "failed",
    });
    const getPendingReview = vi
      .fn()
      .mockResolvedValueOnce(pendingReview())
      .mockResolvedValue(null);
    const repository = stubRepository({
      acceptPendingReview: vi.fn().mockResolvedValue(true),
      getAdaptationAttempt: vi.fn().mockResolvedValue({
        attempt: storedAttempt(),
        transformation: pendingReview().transformation,
      }),
      getPendingReview,
      // The accepted scaffold was generated from the version before the head.
      getPrimaryTransformationInput: vi
        .fn()
        .mockResolvedValue(storedDocument(NEXT_DOCUMENT_ID)),
    });
    const dependencies = stubDependencies({
      getLatestJob: vi.fn((_, kinds: readonly string[]) =>
        Promise.resolve(kinds.length === 1 ? null : failedRetry),
      ),
      repository,
    });

    const state = await acceptWorksheetScaffoldingReview(
      { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID },
      teacher,
      dependencies,
    );

    expect(state?.job).toBeNull();
    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "suggestions.generate" }),
    );
  });

  it("queues fresh suggestions against the current head", async () => {
    const dependencies = stubDependencies();

    await enqueueWorksheetScaffoldingRetrySuggestions(
      { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith({
      concurrencyKey: `adaptation:${ADAPTATION_ID}:head:${DOCUMENT_ID}`,
      idempotencyKey: `retrySuggestions:${DOCUMENT_ID}:${REQUEST_ID}`,
      input: {
        adaptationId: ADAPTATION_ID,
        flowId: "worksheet-scaffolding",
        resourceDocumentId: DOCUMENT_ID,
      },
      kind: "suggestions.generate",
      teacherId: teacher.teacherId,
    });
  });

  it("refuses fresh suggestions while a review is pending", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });

    await expect(
      enqueueWorksheetScaffoldingRetrySuggestions(
        { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("refuses fresh suggestions for an inaccessible adaptation", async () => {
    const repository = stubRepository({
      getAdaptationHead: vi.fn().mockResolvedValue(null),
    });
    const dependencies = stubDependencies({ repository });

    await expect(
      enqueueWorksheetScaffoldingRetrySuggestions(
        { adaptationId: ADAPTATION_ID, requestId: REQUEST_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(repository.getPendingReview).not.toHaveBeenCalled();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("queues removal of an accepted contribution on the current head", async () => {
    const contributed = contributedWorksheet();
    const removalJob = {
      failureMessage: null,
      id: JOB_ID,
      kind: "transformations.remove",
      status: "queued",
    } as const;
    const dependencies = stubDependencies({
      getLatestJob: vi.fn().mockResolvedValue(removalJob),
      repository: stubRepository({
        getAdaptationHead: vi.fn().mockResolvedValue(head(DOCUMENT_ID, contributed)),
        isAcceptedContribution: vi.fn().mockResolvedValue(true),
      }),
    });

    const state = await enqueueWorksheetScaffoldingRemoval(
      { adaptationId: ADAPTATION_ID, contributionId: TRANSFORMATION_ID },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith({
      concurrencyKey: `adaptation:${ADAPTATION_ID}:head:${DOCUMENT_ID}`,
      idempotencyKey: `remove:${DOCUMENT_ID}:${TRANSFORMATION_ID}`,
      input: {
        adaptationId: ADAPTATION_ID,
        contributionId: TRANSFORMATION_ID,
        resourceDocumentId: DOCUMENT_ID,
      },
      kind: "transformations.remove",
    });
    expect(state).toMatchObject({ job: removalJob });
  });

  it("records that no scaffold is required at an existing target", async () => {
    const question = getResourceNodesByType(worksheet, "question")[0];
    if (question === undefined) {
      throw new Error("The worksheet fixture needs a question.");
    }
    const dependencies = stubDependencies();

    await enqueueWorksheetScaffoldingDismissal(
      { adaptationId: ADAPTATION_ID, targetBlockId: question.id },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith({
      concurrencyKey: `adaptation:${ADAPTATION_ID}:head:${DOCUMENT_ID}`,
      idempotencyKey: `dismiss:${DOCUMENT_ID}:${question.id}`,
      input: {
        adaptationId: ADAPTATION_ID,
        resourceDocumentId: DOCUMENT_ID,
        targetBlockId: question.id,
      },
      kind: "transformations.dismiss",
    });
  });

  it.each(["accept", "retry", "undo"] as const)(
    "refuses to %s an attempt that is not the pending review",
    async (action) => {
      const run = {
        accept: acceptWorksheetScaffoldingReview,
        retry: enqueueWorksheetScaffoldingRetryTransformation,
        undo: undoWorksheetScaffoldingReview,
      }[action];
      const repository = stubRepository({
        getPendingReview: vi
          .fn()
          .mockResolvedValue(pendingReview({ attempt: { id: NEXT_DOCUMENT_ID } })),
      });
      const dependencies = stubDependencies({ repository });

      await expect(
        run(
          {
            adaptationId: ADAPTATION_ID,
            attemptId: ATTEMPT_ID,
            requestId: REQUEST_ID,
          },
          teacher,
          dependencies,
        ),
      ).resolves.toBeNull();
      expect(dependencies.enqueue).not.toHaveBeenCalled();
      expect(repository.acceptPendingReview).not.toHaveBeenCalled();
      expect(repository.undoPendingReview).not.toHaveBeenCalled();
    },
  );

  it("reports a lost race rather than a state where acceptance did not happen", async () => {
    const repository = stubRepository({
      acceptPendingReview: vi.fn().mockResolvedValue(false),
      getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
    });
    const dependencies = stubDependencies({ repository });

    await expect(
      acceptWorksheetScaffoldingReview(
        { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
  });

  it("refuses to undo when the transformation's input document is gone", async () => {
    const repository = stubRepository({
      getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      getPrimaryTransformationInput: vi.fn().mockResolvedValue(null),
    });
    const dependencies = stubDependencies({ repository });

    await expect(
      undoWorksheetScaffoldingReview(
        { adaptationId: ADAPTATION_ID, attemptId: ATTEMPT_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(repository.undoPendingReview).not.toHaveBeenCalled();
  });

  it("refuses to remove a contribution that is not on the worksheet", async () => {
    const dependencies = stubDependencies();

    await expect(
      enqueueWorksheetScaffoldingRemoval(
        { adaptationId: ADAPTATION_ID, contributionId: TRANSFORMATION_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("refuses to remove a contribution the teacher never accepted", async () => {
    const contributed = contributedWorksheet();
    const dependencies = stubDependencies({
      repository: stubRepository({
        getAdaptationHead: vi.fn().mockResolvedValue(head(DOCUMENT_ID, contributed)),
        isAcceptedContribution: vi.fn().mockResolvedValue(false),
      }),
    });

    await expect(
      enqueueWorksheetScaffoldingRemoval(
        { adaptationId: ADAPTATION_ID, contributionId: TRANSFORMATION_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("refuses to remove an accepted contribution while another review is pending", async () => {
    const contributed = contributedWorksheet();
    const dependencies = stubDependencies({
      repository: stubRepository({
        getAdaptationHead: vi.fn().mockResolvedValue(head(DOCUMENT_ID, contributed)),
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });

    await expect(
      enqueueWorksheetScaffoldingRemoval(
        { adaptationId: ADAPTATION_ID, contributionId: TRANSFORMATION_ID },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it("dismisses the whole document when no target is named", async () => {
    const dependencies = stubDependencies();

    await enqueueWorksheetScaffoldingDismissal(
      { adaptationId: ADAPTATION_ID, targetBlockId: null },
      teacher,
      dependencies,
    );

    expect(dependencies.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        input: {
          adaptationId: ADAPTATION_ID,
          resourceDocumentId: DOCUMENT_ID,
          targetBlockId: null,
        },
      }),
    );
  });

  it("refuses dismissal while a review is pending", async () => {
    const dependencies = stubDependencies({
      repository: stubRepository({
        getPendingReview: vi.fn().mockResolvedValue(pendingReview()),
      }),
    });

    await expect(
      enqueueWorksheetScaffoldingDismissal(
        { adaptationId: ADAPTATION_ID, targetBlockId: null },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    ["accept", acceptWorksheetScaffoldingReview],
    ["undo", undoWorksheetScaffoldingReview],
    ["retry", enqueueWorksheetScaffoldingRetryTransformation],
  ] as const)(
    "declines %s on an adaptation the teacher does not own",
    async (_, run) => {
      const dependencies = stubDependencies({
        repository: stubRepository({
          getAdaptationHead: vi.fn().mockResolvedValue(null),
        }),
      });

      await expect(
        run(
          {
            adaptationId: ADAPTATION_ID,
            attemptId: ATTEMPT_ID,
            requestId: REQUEST_ID,
          },
          teacher,
          dependencies,
        ),
      ).resolves.toBeNull();
    },
  );

  it("does not dismiss a target outside the current document", async () => {
    const dependencies = stubDependencies();

    await expect(
      enqueueWorksheetScaffoldingDismissal(
        { adaptationId: ADAPTATION_ID, targetBlockId: "missing" },
        teacher,
        dependencies,
      ),
    ).resolves.toBeNull();
    expect(dependencies.enqueue).not.toHaveBeenCalled();
  });
});
