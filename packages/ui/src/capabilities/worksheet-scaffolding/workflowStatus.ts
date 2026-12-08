import type {
  UsageLimitReached,
  WorksheetScaffoldingJobKind,
  WorksheetScaffoldingState,
} from "@oaknational/resource-adapter-contracts/internal";

import { jobIsBusy } from "./workflowState.js";

export type WorkflowStatus = Readonly<{
  message: string;
  title?: string;
  tone: "info" | "neutral" | "warning" | "working";
}>;

export const LOADING_STATUS = {
  message: "Loading your worksheet…",
  tone: "working",
} as const satisfies WorkflowStatus;

export const NEEDS_SETUP_STATUS = {
  message: "Finish setting up your account to adapt this lesson.",
  title: "Your account isn't set up yet",
  tone: "neutral",
} as const satisfies WorkflowStatus;

export const PREPARING_SCAFFOLDS_STATUS = {
  message: "Preparing your scaffolds…",
  tone: "working",
} as const satisfies WorkflowStatus;

function suggestedSentence(count: number): string {
  if (count === 0) {
    return "There are no suggested scaffolds.";
  }
  if (count === 1) {
    return "There is one suggested scaffold. Review and accept to add it to a practice task.";
  }
  return `There are ${count} suggested scaffolds. Review and accept to add scaffolds to practice tasks.`;
}

function addedSentence(count: number): string {
  if (count === 0) {
    return "";
  }
  return count === 1
    ? "One scaffold has been added."
    : `${count} scaffolds have been added.`;
}

function scaffoldStatusMessage(suggestedCount: number, addedCount: number): string {
  return [suggestedSentence(suggestedCount), addedSentence(addedCount)]
    .filter((sentence) => sentence !== "")
    .join(" ");
}

/** One entry per job kind, so a new kind cannot silently lose its progress status. */
const BUSY_STATUSES = {
  "suggestions.apply": {
    message: "Updating the worksheet with your chosen scaffold.",
    title: "Applying scaffold",
    tone: "working",
  },
  "suggestions.generate": PREPARING_SCAFFOLDS_STATUS,
  "transformations.dismiss": {
    message: "Updating the worksheet's scaffold choices.",
    title: "Updating scaffold choices",
    tone: "working",
  },
  "transformations.remove": {
    message: "Updating the worksheet and finding new scaffold suggestions.",
    title: "Removing scaffold",
    tone: "working",
  },
  "transformations.retry": {
    message: "Creating another version of this scaffold.",
    title: "Trying scaffold again",
    tone: "working",
  },
} as const satisfies Record<WorksheetScaffoldingJobKind, WorkflowStatus>;

const localDateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

function modelJobLimitStatus({
  retryAt,
}: UsageLimitReached<"model_jobs_24h">): WorkflowStatus {
  return {
    message: `You can add scaffolds again after ${localDateTime.format(new Date(retryAt))}.`,
    title: "You've reached your fair usage limit",
    tone: "warning",
  };
}

const FAILURE_TITLES = {
  "suggestions.apply": "We couldn't apply that scaffold",
  "suggestions.generate": "We couldn't find scaffolds",
  "transformations.dismiss": "We couldn't update your scaffold choices",
  "transformations.remove": "We couldn't remove that scaffold",
  "transformations.retry": "We couldn't try that scaffold again",
} as const satisfies Record<WorksheetScaffoldingJobKind, string>;

export function failureNotice(
  kind: WorksheetScaffoldingJobKind,
  {
    canTryAgain,
    hasPendingReview,
  }: Readonly<{ canTryAgain: boolean; hasPendingReview: boolean }>,
): Readonly<{ message: string; title: string }> {
  const title = FAILURE_TITLES[kind];
  if (kind === "transformations.retry" && hasPendingReview) {
    return {
      message: "You can retry again, accept this version, undo it, or start again.",
      title,
    };
  }
  if (
    canTryAgain &&
    (kind === "suggestions.apply" || kind === "transformations.retry")
  ) {
    return {
      message:
        "Something went wrong. Try again, or start again from your original worksheet.",
      title: "We can't show this scaffold",
    };
  }
  if (canTryAgain) {
    return {
      message:
        "Try again to keep the scaffolds you have added, or start again to reopen the original worksheet.",
      title,
    };
  }
  return { message: "Start again to reopen the original worksheet.", title };
}

export function foundNoScaffolds(
  state: WorksheetScaffoldingState,
  suggestedCount: number,
): boolean {
  return (
    suggestedCount === 0 &&
    state.withheld === null &&
    state.job?.kind === "suggestions.generate" &&
    state.job.status === "succeeded"
  );
}

export function readyStatus(
  state: WorksheetScaffoldingState,
  suggestedCount: number,
  addedCount: number,
  hasLocalProgress: boolean,
): WorkflowStatus | null {
  // A spinner beside the chosen suggestion reports that application itself, so the
  // banner keeps the standing summary rather than repeating the same progress.
  const reportedLocally = hasLocalProgress && state.job?.kind === "suggestions.apply";
  if (state.job !== null && jobIsBusy(state) && !reportedLocally) {
    return BUSY_STATUSES[state.job.kind];
  }
  if (state.modelWorkBlocked !== null) {
    return modelJobLimitStatus(state.modelWorkBlocked);
  }
  if (state.job?.status === "failed") {
    return null;
  }
  if (suggestedCount > 0 || addedCount > 0) {
    return {
      message: scaffoldStatusMessage(suggestedCount, addedCount),
      tone: "info",
    };
  }
  if (foundNoScaffolds(state, suggestedCount)) {
    return {
      message:
        "We didn't find a useful scaffold for this worksheet. It may already give pupils the support they need.",
      title: "No scaffolds suggested",
      tone: "neutral",
    };
  }
  return null;
}
