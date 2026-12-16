import { randomUUID } from "node:crypto";

import { getDatabaseClient, JobStatus, jobs } from "@oaknational/resource-adapter-db";
import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import {
  claimJob,
  completeJob,
  createOrGetJob,
  ConcurrencyConflictError,
  failJob,
  findExistingJob,
  getJob,
  getLatestJobForConcurrencyKey,
  IdempotencyConflictError,
  recordWorkflowRun,
} from "./job-repository";

const describeWithDatabase =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? describe : describe.skip;

describeWithDatabase("job repository integration", () => {
  const createdJobIds: string[] = [];

  afterEach(async () => {
    const ids = createdJobIds.splice(0);

    if (ids.length > 0) {
      await getDatabaseClient().delete(jobs).where(inArray(jobs.id, ids));
    }
  });

  it("deduplicates requests and rejects reuse with different input", async () => {
    const idempotencyKey = `integration-${randomUUID()}`;
    const first = await createOrGetJob({
      idempotencyKey,
      input: { message: "hello" },
      kind: "test.echo",
    });
    createdJobIds.push(first.job.id);

    const duplicate = await createOrGetJob({
      idempotencyKey,
      input: { message: "hello" },
      kind: "test.echo",
    });

    expect(first.created).toBe(true);
    expect(duplicate).toMatchObject({
      created: false,
      job: { id: first.job.id },
    });
    await expect(
      createOrGetJob({
        idempotencyKey,
        input: { message: "different" },
        kind: "test.echo",
      }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("records which teacher a job counts against only when asked to", async () => {
    const counted = await createOrGetJob({
      countsAgainstClerkUserId: "user_test_counted",
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "counted" },
      kind: "test.echo",
    });
    const uncounted = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "uncounted" },
      kind: "test.echo",
    });
    createdJobIds.push(counted.job.id, uncounted.job.id);

    expect(counted.job.countsAgainstClerkUserId).toBe("user_test_counted");
    expect(uncounted.job.countsAgainstClerkUserId).toBeNull();
  });

  it("finds what an enqueue would resolve to without inserting", async () => {
    const concurrencyKey = `integration-${randomUUID()}`;
    const request = {
      concurrencyKey,
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "first" },
      kind: "test.echo",
    };

    await expect(findExistingJob(request)).resolves.toBeNull();

    const { job } = await createOrGetJob(request);
    createdJobIds.push(job.id);

    await expect(findExistingJob(request)).resolves.toMatchObject({ id: job.id });
    await expect(
      findExistingJob({ ...request, idempotencyKey: `integration-${randomUUID()}` }),
    ).rejects.toBeInstanceOf(ConcurrencyConflictError);
    await expect(
      findExistingJob({ ...request, input: { message: "different" } }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("rejects a different active request and releases its concurrency key on failure", async () => {
    const concurrencyKey = `integration-${randomUUID()}`;
    const first = await createOrGetJob({
      concurrencyKey,
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "first" },
      kind: "test.echo",
    });
    createdJobIds.push(first.job.id);

    await expect(
      createOrGetJob({
        concurrencyKey,
        idempotencyKey: `integration-${randomUUID()}`,
        input: { message: "second" },
        kind: "test.echo",
      }),
    ).rejects.toBeInstanceOf(ConcurrencyConflictError);

    await failJob(first.job.id, null, {
      code: "test_failure",
      message: "The first job finished.",
    });
    const afterFailure = await createOrGetJob({
      concurrencyKey,
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "third" },
      kind: "test.echo",
    });
    createdJobIds.push(afterFailure.job.id);
    expect(afterFailure.created).toBe(true);
  });

  it("allows only one workflow run to claim and complete a job", async () => {
    const created = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "hello" },
      kind: "test.echo",
    });
    createdJobIds.push(created.job.id);

    await expect(claimJob(created.job.id, "wrun_winner")).resolves.toEqual({
      kind: "test.echo",
      outcome: "claimed",
    });
    await expect(claimJob(created.job.id, "wrun_winner")).resolves.toEqual({
      kind: "test.echo",
      outcome: "claimed",
    });
    await expect(claimJob(created.job.id, "wrun_duplicate")).resolves.toEqual({
      outcome: "ignored",
    });

    await completeJob(created.job.id, "wrun_winner");
    await expect(completeJob(created.job.id, "wrun_winner")).resolves.toBeUndefined();

    await expect(getJob(created.job.id)).resolves.toMatchObject({
      status: JobStatus.SUCCEEDED,
      workflowRunId: "wrun_winner",
    });
  });

  it("reads a job by id and returns null when it is absent", async () => {
    const created = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "hello" },
      kind: "test.echo",
    });
    createdJobIds.push(created.job.id);

    await expect(getJob(created.job.id)).resolves.toMatchObject({
      id: created.job.id,
      status: JobStatus.QUEUED,
    });
    await expect(getJob(randomUUID())).resolves.toBeNull();
  });

  it("records a workflow run only while none is set", async () => {
    const created = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "hello" },
      kind: "test.echo",
    });
    createdJobIds.push(created.job.id);

    await recordWorkflowRun(created.job.id, "wrun_first");
    await recordWorkflowRun(created.job.id, "wrun_second");

    await expect(getJob(created.job.id)).resolves.toMatchObject({
      workflowRunId: "wrun_first",
    });
  });

  it("marks a queued job as failed with a failure code and message", async () => {
    const created = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "hello" },
      kind: "test.echo",
    });
    createdJobIds.push(created.job.id);

    await failJob(created.job.id, null, {
      code: "job_execution_failed",
      message: "The background job failed while executing.",
    });

    await expect(getJob(created.job.id)).resolves.toMatchObject({
      failureCode: "job_execution_failed",
      failureMessage: "The background job failed while executing.",
      status: JobStatus.FAILED,
    });
  });

  it("fails a running job for its owning workflow run", async () => {
    const created = await createOrGetJob({
      idempotencyKey: `integration-${randomUUID()}`,
      input: { message: "hello" },
      kind: "test.echo",
    });
    createdJobIds.push(created.job.id);
    await claimJob(created.job.id, "wrun_owner");

    await failJob(created.job.id, "wrun_owner", {
      code: "job_execution_failed",
      message: "The background job failed while executing.",
    });

    await expect(getJob(created.job.id)).resolves.toMatchObject({
      status: JobStatus.FAILED,
      workflowRunId: "wrun_owner",
    });
  });

  it("prefers a job still in flight over a newer finished one", async () => {
    const concurrencyKey = `integration-${randomUUID()}`;
    const create = async (key: string) => {
      const { job } = await createOrGetJob({
        concurrencyKey: key,
        idempotencyKey: `integration-${randomUUID()}`,
        input: { message: "hello" },
        kind: "test.echo",
      });
      createdJobIds.push(job.id);
      return job;
    };
    const fail = (id: string) =>
      failJob(id, null, { code: "test_failure", message: "The job finished." });

    const finished = await create(concurrencyKey);
    await fail(finished.id);
    const queued = await create(concurrencyKey);
    // Only one job per key can be in flight, so the finished one is made newer
    // afterwards. One second keeps the queued job inside its deadline.
    await getDatabaseClient()
      .update(jobs)
      .set({ createdAt: new Date(finished.createdAt.getTime() - 1_000) })
      .where(eq(jobs.id, queued.id));
    await create(`integration-${randomUUID()}`);

    await expect(
      getLatestJobForConcurrencyKey(concurrencyKey, ["test.echo"]),
    ).resolves.toMatchObject({ id: queued.id });

    await fail(queued.id);
    await expect(
      getLatestJobForConcurrencyKey(concurrencyKey, ["test.echo"]),
    ).resolves.toMatchObject({ id: finished.id });
  });

  describe("deadlines", () => {
    const create = async (kind: string, concurrencyKey: string) => {
      const { job } = await createOrGetJob({
        concurrencyKey,
        idempotencyKey: `integration-${randomUUID()}`,
        input: { message: "hello" },
        kind,
      });
      createdJobIds.push(job.id);
      return job;
    };
    const age = (id: string, ms: number) =>
      getDatabaseClient()
        .update(jobs)
        .set({ createdAt: new Date(Date.now() - ms) })
        .where(eq(jobs.id, id));

    it("fails queued and running jobs that are past their deadline", async () => {
      const queuedKey = `integration-${randomUUID()}`;
      const runningKey = `integration-${randomUUID()}`;
      const queued = await create("test.echo", queuedKey);
      const running = await create("test.echo", runningKey);
      await claimJob(running.id, "wrun_late");
      await age(queued.id, 31_000);
      await age(running.id, 31_000);

      for (const [key, id] of [
        [queuedKey, queued.id],
        [runningKey, running.id],
      ] as const) {
        await expect(
          getLatestJobForConcurrencyKey(key, ["test.echo"]),
        ).resolves.toMatchObject({
          completedAt: expect.any(Date),
          failureCode: "job_timed_out",
          id,
          status: JobStatus.FAILED,
        });
      }
    });

    it("takes the deadline from the job's kind", async () => {
      const byKind = async (kind: string) => {
        const concurrencyKey = `integration-${randomUUID()}`;
        const job = await create(kind, concurrencyKey);
        await age(job.id, 31_000);
        return {
          job,
          read: () => getLatestJobForConcurrencyKey(concurrencyKey, [kind]),
        };
      };
      const removal = await byKind("transformations.remove");
      const unregistered = await byKind("test.unregistered");
      const generation = await byKind("suggestions.generate");

      await expect(removal.read()).resolves.toMatchObject({ status: JobStatus.FAILED });
      await expect(unregistered.read()).resolves.toMatchObject({
        status: JobStatus.FAILED,
      });
      await expect(generation.read()).resolves.toMatchObject({
        status: JobStatus.QUEUED,
      });

      await age(generation.job.id, 121_000);
      await expect(generation.read()).resolves.toMatchObject({
        failureCode: "job_timed_out",
        status: JobStatus.FAILED,
      });
    });

    it("leaves finished jobs and jobs inside their deadline alone", async () => {
      const recentKey = `integration-${randomUUID()}`;
      const finishedKey = `integration-${randomUUID()}`;
      const recent = await create("test.echo", recentKey);
      const finished = await create("test.echo", finishedKey);
      await claimJob(finished.id, "wrun_finished");
      await completeJob(finished.id, "wrun_finished");
      await age(recent.id, 29_000);
      await age(finished.id, 31_000);

      await expect(
        getLatestJobForConcurrencyKey(recentKey, ["test.echo"]),
      ).resolves.toMatchObject({ failureCode: null, status: JobStatus.QUEUED });
      await expect(
        getLatestJobForConcurrencyKey(finishedKey, ["test.echo"]),
      ).resolves.toMatchObject({ failureCode: null, status: JobStatus.SUCCEEDED });
    });

    it("releases the concurrency key once a job times out", async () => {
      const concurrencyKey = `integration-${randomUUID()}`;
      const stuck = await create("test.echo", concurrencyKey);
      await age(stuck.id, 31_000);

      await expect(create("test.echo", concurrencyKey)).rejects.toBeInstanceOf(
        ConcurrencyConflictError,
      );
      await getLatestJobForConcurrencyKey(concurrencyKey, ["test.echo"]);

      await expect(create("test.echo", concurrencyKey)).resolves.toMatchObject({
        status: JobStatus.QUEUED,
      });
    });
  });
});
