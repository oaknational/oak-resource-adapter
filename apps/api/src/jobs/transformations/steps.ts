import {
  executeRemoveTransformation,
  executeRetryTransformation,
  executeDismissTransformations,
} from "../../worksheet-scaffolding/execution";
import { withStepFailureReporting } from "../with-step-failure-reporting";

export async function executeRemoveTransformationStep(jobId: string): Promise<void> {
  "use step";

  return withStepFailureReporting(jobId, () => executeRemoveTransformation(jobId));
}

export async function executeRetryTransformationStep(jobId: string): Promise<void> {
  "use step";

  return withStepFailureReporting(jobId, () => executeRetryTransformation(jobId));
}

export async function executeDismissTransformationsStep(jobId: string): Promise<void> {
  "use step";

  return withStepFailureReporting(jobId, () => executeDismissTransformations(jobId));
}
