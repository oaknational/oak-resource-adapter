import type {
  LimitedTeacherAllowance,
  WorksheetScaffoldingEntry,
  WorksheetScaffoldingEntryOutcome,
  WorksheetScaffoldingOpenRequest,
  WorksheetScaffoldingState,
} from "@oaknational/resource-adapter-contracts/internal";
import type { ResourceAdapterAuthenticatedTeacher } from "@oaknational/resource-adapter-contracts/server";
import { raLogger } from "@oaknational/resource-adapter-logger";

import { type CalendarMonth, ukCalendarMonth } from "../calendar/uk-calendar-month";
import { CAPABILITY } from "./capability";
import {
  defaultDependencies,
  type WorksheetScaffoldingDependencies,
  type WorksheetScaffoldingServiceRepository,
} from "./dependencies";
import type { AdaptationAllowance } from "../usage/adaptation-allowance";
import {
  adaptationAllowanceFor,
  allowanceIfSpending,
  getTeacherAllowance,
} from "../usage/allowance-service";
import type { AdaptationCreationResult } from "./repository";
import { getWorksheetScaffoldingState } from "./service";

const log = raLogger("usage");

const RESUMABLE_WINDOW_DAYS = 30;

/** Reopen unless a failure left nothing to do but start again. */
async function reopen(
  query: Parameters<
    WorksheetScaffoldingServiceRepository["findReopenableAdaptation"]
  >[0],
  target: ResourceAdapterAuthenticatedTeacher,
  dependencies: WorksheetScaffoldingDependencies,
): Promise<WorksheetScaffoldingState | null> {
  const reopenable = await dependencies.repository.findReopenableAdaptation(query);
  if (reopenable === null) {
    return null;
  }
  const state = await getWorksheetScaffoldingState(reopenable.id, target, dependencies);
  return state?.job?.status === "failed" && state.suggestions.length === 0
    ? null
    : state;
}

async function createWithinAllowance(
  create: (allowance: AdaptationAllowance) => Promise<AdaptationCreationResult>,
  teacherId: string,
  month: CalendarMonth,
  { access, adaptedResourcesPerMonth }: WorksheetScaffoldingDependencies,
): Promise<AdaptationCreationResult> {
  const limit = adaptedResourcesPerMonth();
  const created = await create(
    adaptationAllowanceFor(await access.resolve(teacherId), month, limit),
  );
  if (created.outcome !== "usageLimitReached") {
    return created;
  }
  // A cached lookup can predate a grant.
  const rechecked = adaptationAllowanceFor(
    await access.recheck(teacherId),
    month,
    limit,
  );
  return rechecked === "unlimited" ? create("unlimited") : created;
}

async function resumeOrReopen(
  lesson: WorksheetScaffoldingOpenRequest["lesson"],
  target: ResourceAdapterAuthenticatedTeacher,
  dependencies: WorksheetScaffoldingDependencies,
): Promise<WorksheetScaffoldingEntryOutcome | null> {
  const recentAdaptationsOfLesson = {
    capabilityId: CAPABILITY.id,
    lesson,
    notBefore: dependencies.resumableCutoff(RESUMABLE_WINDOW_DAYS),
    teacherId: target.teacherId,
  };
  const resumable = await dependencies.repository.findResumableAdaptation(
    recentAdaptationsOfLesson,
  );
  if (resumable !== null) {
    return {
      outcome: "resumable",
      resumable: {
        adaptationId: resumable.id,
        pendingScaffoldCount: resumable.pendingScaffoldCount,
        scaffoldCount: resumable.scaffoldCount,
        updatedAt: resumable.updatedAt.toISOString(),
      },
    };
  }

  const reopened = await reopen(recentAdaptationsOfLesson, target, dependencies);
  return reopened === null ? null : { outcome: "reopened", state: reopened };
}

async function keepWhilePaused(
  adaptationId: string,
  target: ResourceAdapterAuthenticatedTeacher,
  dependencies: WorksheetScaffoldingDependencies,
): Promise<WorksheetScaffoldingEntryOutcome | null> {
  const state = await getWorksheetScaffoldingState(adaptationId, target, dependencies);
  return state === null
    ? null
    : {
        outcome: "reopened",
        state: { ...state, modelWorkBlocked: { kind: "model_invocation_paused" } },
      };
}

/** Lesson entry checks current eligibility; calls by adaptation ID use stored work. */
export async function openWorksheetScaffolding(
  request: WorksheetScaffoldingOpenRequest,
  target: ResourceAdapterAuthenticatedTeacher,
  dependencies: WorksheetScaffoldingDependencies = defaultDependencies,
): Promise<WorksheetScaffoldingEntry | null> {
  const outcome = await enter(request, target, dependencies);
  if (
    outcome === null ||
    outcome.outcome === "needsSetup" ||
    outcome.outcome === "needsTerms" ||
    outcome.outcome === "modelInvocationPaused" ||
    outcome.outcome === "needsSpendConfirmation"
  ) {
    return outcome;
  }
  return { ...outcome, allowance: await getTeacherAllowance(target, dependencies) };
}

async function enter(
  request: WorksheetScaffoldingOpenRequest,
  target: ResourceAdapterAuthenticatedTeacher,
  dependencies: WorksheetScaffoldingDependencies,
): Promise<
  | WorksheetScaffoldingEntryOutcome
  | Readonly<{ outcome: "needsSetup" }>
  | Readonly<{ outcome: "needsTerms" }>
  | Readonly<{ outcome: "modelInvocationPaused" }>
  | Readonly<{ outcome: "needsSpendConfirmation"; allowance: LimitedTeacherAllowance }>
  | null
> {
  const { lesson, replacing, spendConfirmed } = request;
  const { repository } = dependencies;

  const admission = await dependencies.admitToCapability(
    { capabilityId: CAPABILITY.id, lesson },
    target,
  );
  if (admission.outcome === "modelInvocationPaused") {
    return replacing === undefined
      ? admission
      : keepWhilePaused(replacing.adaptationId, target, dependencies);
  }
  if (admission.outcome === "unavailable") {
    return null;
  }
  if (admission.outcome === "needsSetup" || admission.outcome === "needsTerms") {
    return admission;
  }
  const { locator } = admission;

  if (replacing === undefined) {
    const recent = await resumeOrReopen(lesson, target, dependencies);
    if (recent !== null) {
      return recent;
    }
  }

  if (spendConfirmed !== true) {
    const allowance = await allowanceIfSpending(
      target,
      { capabilityId: CAPABILITY.id, lesson },
      dependencies,
    );
    // With none left, the create below refuses and reports the limit.
    if (allowance !== null && allowance.remaining > 0) {
      return { outcome: "needsSpendConfirmation", allowance };
    }
  }

  const adaptationInput = {
    capabilityId: CAPABILITY.id,
    document: await dependencies.readSourceDocument(locator),
    lesson,
    teacherId: target.teacherId,
  };
  const create = (allowance: AdaptationAllowance) =>
    replacing === undefined
      ? repository.createAdaptationWithSourceDocument({ ...adaptationInput, allowance })
      : repository.replaceAdaptationWithSourceDocument({
          ...adaptationInput,
          allowance,
          replacingAdaptationId: replacing.adaptationId,
          replacementRequestId: replacing.requestId,
        });
  const month = ukCalendarMonth(dependencies.now());
  const created = await createWithinAllowance(
    create,
    target.teacherId,
    month,
    dependencies,
  );
  if (created.outcome === "usageLimitReached") {
    const usageLimit = {
      kind: "adapted_resources_month",
      retryAt: month.resetsAt.toISOString(),
    } as const;
    log.warn("Usage limit reached", {
      limitKind: usageLimit.kind,
      retryAt: usageLimit.retryAt,
    });
    return { outcome: "usageLimitReached", usageLimit };
  }

  const state = await getWorksheetScaffoldingState(
    created.adaptationId,
    target,
    dependencies,
  );
  return state === null ? null : { outcome: "opened", state };
}
