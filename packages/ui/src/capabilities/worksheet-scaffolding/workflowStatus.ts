import type {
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

export const MODEL_INVOCATION_PAUSED_STATUS = {
  message: "Try adding scaffolds again later.",
  title: "Adapt with AI is unavailable right now",
  tone: "warning",
} as const satisfies WorkflowStatus;

export const PREPARING_SCAFFOLDS_STATUS = {
  message: "Preparing your scaffolds…",
  tone: "working",
} as const satisfies WorkflowStatus;

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export type ScaffoldCounts = Readonly<{ added: number; toReview: number }>;

/** A scaffold under review is in the document but still waits on the teacher. */
export function scaffoldCounts(
  state: WorksheetScaffoldingState,
  suggestedCount: number,
  contributionCount: number,
): ScaffoldCounts {
  const underReview = state.pendingReview === null ? 0 : 1;
  return {
    added: Math.max(contributionCount - underReview, 0),
    toReview: suggestedCount + underReview,
  };
}

function scaffoldStatusMessage({ added, toReview }: ScaffoldCounts): string {
  if (added > 0) {
    const more = toReview > 0 ? `, ${toReview} more to review` : "";
    return `${plural(added, "scaffold")} added${more}.`;
  }
  return toReview === 1
    ? "One suggestion is ready below. Add it if your pupils need it, then download the worksheet."
    : `${toReview} suggestions are ready below. Add the ones your pupils need, then download the worksheet.`;
}

export function scaffoldTally({ added, toReview }: ScaffoldCounts): string {
  return `${plural(added, "scaffold")} added · ${toReview} to review`;
}

export function startAgainMessage(added: number, hasPendingReview: boolean): string {
  if (added === 0) return "This removes the scaffold you're reviewing.";
  const removed = `This removes ${plural(added, "added scaffold")}`;
  return hasPendingReview ? `${removed} and the one you're reviewing.` : `${removed}.`;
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

export const APPLYING_SCAFFOLD_STATUS = BUSY_STATUSES["suggestions.apply"];

const localDateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

function modelWorkBlockedStatus(
  blocked: NonNullable<WorksheetScaffoldingState["modelWorkBlocked"]>,
): WorkflowStatus {
  if (blocked.kind === "model_invocation_paused") {
    return MODEL_INVOCATION_PAUSED_STATUS;
  }
  return {
    message: `You can add scaffolds again after ${localDateTime.format(new Date(blocked.retryAt))}.`,
    title: "You've reached your fair usage limit",
    tone: "warning",
  };
}

export const SCAFFOLD_UNAVAILABLE_TITLE = "We can't show this scaffold";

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
      message:
        "You can try another version, add this one to the worksheet, undo it, or start again.",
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
      title: SCAFFOLD_UNAVAILABLE_TITLE,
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
  contributionCount: number,
  hasLocalProgress: boolean,
): WorkflowStatus | null {
  // A spinner beside the chosen suggestion reports that application itself, so the
  // banner keeps the standing summary rather than repeating the same progress.
  const reportedLocally = hasLocalProgress && state.job?.kind === "suggestions.apply";
  if (state.job !== null && jobIsBusy(state) && !reportedLocally) {
    return BUSY_STATUSES[state.job.kind];
  }
  if (state.modelWorkBlocked !== null) {
    return modelWorkBlockedStatus(state.modelWorkBlocked);
  }
  if (state.job?.status === "failed") {
    return null;
  }
  if (suggestedCount > 0 || contributionCount > 0) {
    return {
      message: scaffoldStatusMessage(
        scaffoldCounts(state, suggestedCount, contributionCount),
      ),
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
