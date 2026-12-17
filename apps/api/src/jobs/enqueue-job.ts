import { start } from "workflow/api";
import type { UsageLimitReached } from "@oaknational/resource-adapter-contracts/internal";
import { JobStatus, type Job } from "@oaknational/resource-adapter-db";
import { raLogger } from "@oaknational/resource-adapter-logger";

import { runJob } from "../../workflows/run-job";
import { getFeatureFlagService } from "../feature-flags/service";
import type { FeatureFlagServiceType } from "../feature-flags/types";
import {
  createModelJobLimiter,
  type UsageCheck,
  type UsageLimiter,
} from "../usage/limiter";
import { concurrencyKeySchema, idempotencyKeySchema } from "./domain";
import {
  createOrGetJob,
  failJob,
  findExistingJob,
  recordWorkflowRun,
} from "./job-repository";
import { parseJobInput, type RegisteredJobRequest } from "./registry";

const log = raLogger("usage");

export type EnqueueDependencies = {
  createOrGet: typeof createOrGetJob;
  findExisting: typeof findExistingJob;
  markDispatchFailed: typeof failJob;
  recordRun: typeof recordWorkflowRun;
  startWorkflow: (jobId: string) => Promise<{ runId: string }>;
  flags: Pick<FeatureFlagServiceType, "isEnabled">;
  usage: UsageLimiter;
};

const defaultDependencies: EnqueueDependencies = {
  createOrGet: createOrGetJob,
  findExisting: findExistingJob,
  markDispatchFailed: failJob,
  recordRun: recordWorkflowRun,
  startWorkflow: (jobId) => start(runJob, [jobId]),
  get flags() {
    return getFeatureFlagService();
  },
  usage: createModelJobLimiter(),
};

export type EnqueueResult =
  | Readonly<{ outcome: "enqueued"; job: Job }>
  | Readonly<{ outcome: "modelInvocationPaused" }>
  | Readonly<{
      outcome: "usageLimitReached";
      usageLimit: UsageLimitReached<"model_jobs_24h">;
    }>;

type EnqueueRequest = RegisteredJobRequest & {
  concurrencyKey?: string | undefined;
  idempotencyKey: string;
};

type JobRequest = Parameters<EnqueueDependencies["findExisting"]>[0];

type Refusal =
  | Readonly<{ modelInvocationPaused: true }>
  | Readonly<{ usageLimit: UsageLimitReached<"model_jobs_24h"> }>;

type Admission = Readonly<{ existing: Job | null }> | Refusal;

function refusal(paused: boolean, usage: UsageCheck): Refusal | null {
  if (paused) {
    return { modelInvocationPaused: true };
  }
  return usage.allowed ? null : { usageLimit: usage.usageLimit };
}

/**
 * A model job counts towards its teacher's usage, so the pause and the limit
 * are checked only when this request would insert a row. A replay, or a click
 * on work already running, resolves to the existing job and is never refused.
 */
async function admit(
  request: EnqueueRequest,
  jobRequest: JobRequest,
  dependencies: EnqueueDependencies,
): Promise<Admission> {
  const existing = await dependencies.findExisting(jobRequest);
  if (existing !== null || request.teacherId === undefined) {
    return { existing };
  }
  const [paused, usage] = await Promise.all([
    dependencies.flags.isEnabled("model-invocation-paused", {
      teacherId: request.teacherId,
    }),
    dependencies.usage.check(request.teacherId),
  ]);
  const refused = refusal(paused, usage);
  if (refused === null) {
    return { existing: null };
  }
  // The request may have been admitted while these checks were in flight.
  const admitted = await dependencies.findExisting(jobRequest);
  if (admitted !== null) {
    return { existing: admitted };
  }
  const logged = {
    ...("adaptationId" in request.input
      ? { adaptationId: request.input.adaptationId }
      : {}),
    kind: request.kind,
  };
  if ("usageLimit" in refused) {
    log.warn("Usage limit reached", {
      ...logged,
      limitKind: refused.usageLimit.kind,
      retryAt: refused.usageLimit.retryAt,
    });
  } else {
    log.warn("Model invocation paused", logged);
  }
  return refused;
}

export async function enqueueJob(
  request: EnqueueRequest,
  dependencies: EnqueueDependencies = defaultDependencies,
): Promise<EnqueueResult> {
  const idempotencyKey = idempotencyKeySchema.parse(request.idempotencyKey);
  const concurrencyKey =
    request.concurrencyKey === undefined
      ? undefined
      : concurrencyKeySchema.parse(request.concurrencyKey);
  const input = parseJobInput(request.kind, request.input);
  const jobRequest = {
    ...(concurrencyKey === undefined ? {} : { concurrencyKey }),
    idempotencyKey,
    input,
    kind: request.kind,
  };

  const admission = await admit(request, jobRequest, dependencies);
  if ("modelInvocationPaused" in admission) {
    return { outcome: "modelInvocationPaused" };
  }
  if ("usageLimit" in admission) {
    return { outcome: "usageLimitReached", usageLimit: admission.usageLimit };
  }

  let job = admission.existing;
  let created = false;
  if (job === null) {
    const inserted = await dependencies.createOrGet({
      ...jobRequest,
      countsAgainstClerkUserId: request.teacherId,
    });
    job = inserted.job;
    created = inserted.created;
  }

  const needsDispatch =
    created || (job.status === JobStatus.QUEUED && job.workflowRunId === null);

  if (!needsDispatch) {
    return { job, outcome: "enqueued" };
  }

  let run: { runId: string };
  try {
    run = await dependencies.startWorkflow(job.id);
  } catch (error) {
    await dependencies.markDispatchFailed(job.id, null, {
      code: "workflow_dispatch_failed",
      message: "The job could not be dispatched to the background worker.",
    });
    throw error;
  }

  // The workflow also records its own run ID while atomically claiming the job.
  // This eager write makes a newly queued job observable before its first step.
  await dependencies.recordRun(job.id, run.runId);

  return { job, outcome: "enqueued" };
}
