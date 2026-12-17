import { raLogger } from "@oaknational/resource-adapter-logger";
import { jobFailureSchema, type JobFailure } from "@/jobs/domain";
import { claimJob, completeJob, failJob } from "@/jobs/job-repository";
import { withStepFailureReporting } from "@/jobs/with-step-failure-reporting";

export async function claimJobStep(jobId: string, workflowRunId: string) {
  "use step";

  return withStepFailureReporting(jobId, () => claimJob(jobId, workflowRunId));
}

export async function completeJobStep(
  jobId: string,
  workflowRunId: string,
): Promise<void> {
  "use step";

  return withStepFailureReporting(jobId, () => completeJob(jobId, workflowRunId));
}

export async function failJobStep(
  jobId: string,
  workflowRunId: string,
  failure: JobFailure,
): Promise<void> {
  "use step";

  return withStepFailureReporting(jobId, async () => {
    await failJob(jobId, workflowRunId, jobFailureSchema.parse(failure));
    if (failure.code === "unsupported_job_kind") {
      raLogger("jobs").error(
        new Error("No background worker is registered for this job kind."),
        {
          report: true,
          context: { jobId, workflowRunId },
        },
      );
    }
  });
}
