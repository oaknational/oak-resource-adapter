import {
  executeApplySuggestion,
  executeGenerateSuggestions,
} from "../../worksheet-scaffolding/execution";
import { withStepFailureReporting } from "../with-step-failure-reporting";

export async function executeGenerateSuggestionsStep(jobId: string): Promise<void> {
  "use step";

  return withStepFailureReporting(jobId, () => executeGenerateSuggestions(jobId));
}

export async function executeApplySuggestionStep(jobId: string): Promise<void> {
  "use step";

  return withStepFailureReporting(jobId, () => executeApplySuggestion(jobId));
}
