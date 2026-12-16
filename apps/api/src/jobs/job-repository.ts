import { isDeepStrictEqual } from "node:util";

import {
  getDatabaseClient,
  JobStatus,
  jobs,
  type Job,
} from "@oaknational/resource-adapter-db";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { JobFailure, JobJsonValue } from "./domain";
import { jobDefinitions } from "./registry";

export class IdempotencyConflictError extends Error {
  override readonly name = "IdempotencyConflictError";
}

export class ConcurrencyConflictError extends Error {
  override readonly name = "ConcurrencyConflictError";
}

/** Thrown by work whose job a deadline has already failed, so it stops or rolls back. */
export class JobNotRunningError extends Error {
  override readonly name = "JobNotRunningError";
}

export const JOB_TIMED_OUT: JobFailure = {
  code: "job_timed_out",
  message: "The background job did not finish before its deadline.",
};

const definitions = Object.values(jobDefinitions);
const shortestDeadlineMs = Math.min(...definitions.map(({ deadlineMs }) => deadlineMs));

// Compared with `now()` so both sides use the database clock, which also set
// `created_at`. An unregistered kind gets the shortest deadline.
const deadlineInterval = sql`(CASE ${jobs.kind} ${sql.join(
  definitions.map(
    ({ deadlineMs, kind }) => sql`WHEN ${kind} THEN ${sql.raw(String(deadlineMs))}`,
  ),
  sql` `,
)} ELSE ${sql.raw(String(shortestDeadlineMs))} END) * interval '1 millisecond'`;

export type ClaimedJob = { outcome: "claimed"; kind: string } | { outcome: "ignored" };

type JobRequest = {
  concurrencyKey?: string | undefined;
  idempotencyKey: string;
  kind: string;
  input: JobJsonValue;
};

function matchesRequest(job: Job, request: JobRequest): boolean {
  return (
    job.concurrencyKey === (request.concurrencyKey ?? null) &&
    job.kind === request.kind &&
    isDeepStrictEqual(job.input, request.input)
  );
}

async function findIdempotentJob(request: JobRequest): Promise<Job | null> {
  const [idempotent] = await getDatabaseClient()
    .select()
    .from(jobs)
    .where(eq(jobs.idempotencyKey, request.idempotencyKey))
    .limit(1);
  if (idempotent === undefined) {
    return null;
  }
  if (!matchesRequest(idempotent, request)) {
    throw new IdempotencyConflictError(
      "The idempotency key is already attached to a different job request.",
    );
  }
  return idempotent;
}

async function assertNoActiveJob(concurrencyKey: string | undefined): Promise<void> {
  if (concurrencyKey === undefined) {
    return;
  }
  const [active] = await getDatabaseClient()
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.concurrencyKey, concurrencyKey),
        inArray(jobs.status, [JobStatus.QUEUED, JobStatus.RUNNING]),
      ),
    )
    .limit(1);
  if (active !== undefined) {
    throw new ConcurrencyConflictError(
      `Concurrency key ${concurrencyKey} is already attached to active job ${active.id}.`,
    );
  }
}

/**
 * What `createOrGetJob` would resolve to without inserting: the job already
 * holding the idempotency key, or null when it would insert a new row. Throws as
 * it would when other work holds the concurrency key.
 */
export async function findExistingJob(request: JobRequest): Promise<Job | null> {
  const idempotent = await findIdempotentJob(request);
  if (idempotent !== null) {
    return idempotent;
  }
  await assertNoActiveJob(request.concurrencyKey);
  return null;
}

type NewJobRequest = JobRequest & { countsAgainstClerkUserId?: string | undefined };

type CreatedOrExisting = { job: Job; created: boolean };

/** Null when the row that blocked the insert was gone by the time it was read. */
async function insertOrResolveJob(
  request: NewJobRequest,
): Promise<CreatedOrExisting | null> {
  // Either unique key may arbitrate the race. A loser resolves the row that
  // won instead of depending on a wrapped driver error's constraint name.
  const [created] = await getDatabaseClient()
    .insert(jobs)
    .values({
      concurrencyKey: request.concurrencyKey ?? null,
      countsAgainstClerkUserId: request.countsAgainstClerkUserId ?? null,
      idempotencyKey: request.idempotencyKey,
      input: request.input,
      kind: request.kind,
    })
    .onConflictDoNothing()
    .returning();

  if (created) {
    return { created: true, job: created };
  }

  const idempotent = await findIdempotentJob(request);
  if (idempotent !== null) {
    return { created: false, job: idempotent };
  }

  await assertNoActiveJob(request.concurrencyKey);
  return null;
}

export async function createOrGetJob(
  request: NewJobRequest,
): Promise<CreatedOrExisting> {
  const result =
    (await insertOrResolveJob(request)) ?? (await insertOrResolveJob(request));
  if (result === null) {
    throw new Error(
      `Job with idempotency key ${request.idempotencyKey} was neither inserted nor found.`,
    );
  }
  return result;
}

export async function getJob(id: string): Promise<Job | null> {
  const [job] = await getDatabaseClient()
    .select()
    .from(jobs)
    .where(eq(jobs.id, id))
    .limit(1);

  return job ?? null;
}

export async function recordWorkflowRun(
  jobId: string,
  workflowRunId: string,
): Promise<void> {
  await getDatabaseClient()
    .update(jobs)
    .set({ workflowRunId })
    .where(and(eq(jobs.id, jobId), isNull(jobs.workflowRunId)));
}

export async function claimJob(
  jobId: string,
  workflowRunId: string,
): Promise<ClaimedJob> {
  const database = getDatabaseClient();

  // One atomic statement decides the winner: the run whose UPDATE returns a row
  // holds the job.
  const [claimed] = await database
    .update(jobs)
    .set({
      startedAt: new Date(),
      status: JobStatus.RUNNING,
      workflowRunId,
    })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.status, JobStatus.QUEUED),
        or(isNull(jobs.workflowRunId), eq(jobs.workflowRunId, workflowRunId)),
      ),
    )
    .returning({ kind: jobs.kind });

  if (claimed) {
    return { kind: claimed.kind, outcome: "claimed" };
  }

  // A redelivery of the run that already holds the job must still proceed, so
  // its own claim counts as successful rather than as a duplicate.
  const [job] = await database
    .select({ kind: jobs.kind, status: jobs.status, workflowRunId: jobs.workflowRunId })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);

  if (job?.status === JobStatus.RUNNING && job.workflowRunId === workflowRunId) {
    return { kind: job.kind, outcome: "claimed" };
  }

  return { outcome: "ignored" };
}

export async function completeJob(jobId: string, workflowRunId: string): Promise<void> {
  const database = getDatabaseClient();
  const [completed] = await database
    .update(jobs)
    .set({
      completedAt: new Date(),
      failureCode: null,
      failureMessage: null,
      status: JobStatus.SUCCEEDED,
    })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.status, JobStatus.RUNNING),
        eq(jobs.workflowRunId, workflowRunId),
      ),
    )
    .returning({ id: jobs.id });

  if (completed) {
    return;
  }

  // Completing twice is not an error: a redelivered final step finds the job
  // already succeeded under its own run.
  const [job] = await database
    .select({ status: jobs.status, workflowRunId: jobs.workflowRunId })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);

  if (job?.status === JobStatus.SUCCEEDED && job.workflowRunId === workflowRunId) {
    return;
  }

  throw new Error(`Job ${jobId} could not be completed from its current state.`);
}

export async function failJob(
  jobId: string,
  workflowRunId: string | null,
  failure: JobFailure,
): Promise<void> {
  await getDatabaseClient()
    .update(jobs)
    .set({
      completedAt: new Date(),
      failureCode: failure.code,
      failureMessage: failure.message,
      status: JobStatus.FAILED,
    })
    .where(
      and(
        eq(jobs.id, jobId),
        inArray(jobs.status, [JobStatus.QUEUED, JobStatus.RUNNING]),
        workflowRunId === null
          ? isNull(jobs.workflowRunId)
          : or(isNull(jobs.workflowRunId), eq(jobs.workflowRunId, workflowRunId)),
      ),
    );
}

/**
 * Prefers work still in flight, so a stale failure never masks a running job.
 * First fails in-flight jobs past their kind's deadline: a teacher who is waiting
 * is polling, so this read is what ends a job that will never finish.
 */
export async function getLatestJobForConcurrencyKey(
  concurrencyKey: string,
  kinds: readonly string[],
): Promise<Job | null> {
  const database = getDatabaseClient();
  const matchesConcurrencyKey = and(
    inArray(jobs.kind, [...kinds]),
    eq(jobs.concurrencyKey, concurrencyKey),
  );
  await database
    .update(jobs)
    .set({
      completedAt: sql`now()`,
      failureCode: JOB_TIMED_OUT.code,
      failureMessage: JOB_TIMED_OUT.message,
      status: JobStatus.FAILED,
    })
    .where(
      and(
        matchesConcurrencyKey,
        inArray(jobs.status, [JobStatus.QUEUED, JobStatus.RUNNING]),
        lt(jobs.createdAt, sql`now() - ${deadlineInterval}`),
      ),
    );
  const [activeJob] = await database
    .select()
    .from(jobs)
    .where(
      and(
        matchesConcurrencyKey,
        inArray(jobs.status, [JobStatus.QUEUED, JobStatus.RUNNING]),
      ),
    )
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  if (activeJob !== undefined) {
    return activeJob;
  }
  const [latestJob] = await database
    .select()
    .from(jobs)
    .where(matchesConcurrencyKey)
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  return latestJob ?? null;
}
