import type {
  SupportLevel,
  TeacherAllowance,
  UsageLimitKind,
  WithheldSafetyResult,
  WorksheetScaffoldingJobKind,
} from "@oaknational/resource-adapter-contracts/internal";

import type { ResourceAdapterCapabilityId } from "./capabilities.js";
import { reportToHost } from "./errors.js";
import type { ResourceAdapterErrorHandler } from "./publicTypes.js";
import type { TeachingMaterial } from "./teachingMaterials.js";

/** Replaced at build and test time by the `define` in tsup and Vitest config. */
declare const __RESOURCE_ADAPTER_VERSION__: string;

export type AdaptationRequest =
  | Readonly<{
      requestAction:
        | "open"
        | "resume"
        | "apply"
        | "accept"
        | "undo"
        | "dismiss"
        | "remove"
        | "poll"
        | "refresh"
        | "download";
    }>
  | Readonly<{
      requestAction: "retry";
      retryTarget: "suggestions" | "transformation";
    }>;

/**
 * Mirrors the Avo tracking plan. Values are identifiers, enums and counts only;
 * hosts translate property names and add deployment, identity and consent context.
 */
export type CapabilityAnalyticsEvent =
  | Readonly<{
      name: "Adaptation Started";
      componentType: "resource_adapter_dialog";
      adaptationId: string;
      accessTier: TeacherAllowance["tier"];
      startMode: "new" | "resumed" | "reopened";
    }>
  | Readonly<{
      name: "Adaptation Restart Requested";
      adaptationId: string;
      componentType:
        | "remove_all_scaffolds_button"
        | "start_again_button"
        | "start_from_original_button";
    }>
  | Readonly<{
      name: "Suggestions Displayed";
      componentType: "resource_adapter_dialog";
      adaptationId: string;
      jobId: string;
      suggestionCount: number;
      transformationKinds: readonly string[];
    }>
  | Readonly<{
      name: "New Suggestions Requested";
      adaptationId: string;
      componentType: "generate_new_suggestions_button" | "try_again_button";
    }>
  | Readonly<{
      name: "Suggestion Dismissal Requested";
      adaptationId: string;
      componentType: "no_scaffold_required_button";
      transformationKinds: readonly string[];
    }>
  | Readonly<{
      name: "Transformation Requested";
      adaptationId: string;
      componentType: "suggestion_button";
      transformationKind: string;
      supportLevel?: SupportLevel;
    }>
  | Readonly<{
      name: "Transformation Review Requested";
      adaptationId: string;
      componentType: "accept_button" | "retry_button" | "undo_button";
      reviewAction: "accept" | "retry" | "undo";
      transformationKind: string;
      supportLevel?: SupportLevel;
    }>
  | Readonly<{
      name: "Transformation Reviewed";
      adaptationId: string;
      componentType: "accept_button" | "undo_button";
      reviewAction: "accept" | "undo";
      transformationKind: string;
      supportLevel?: SupportLevel;
    }>
  | Readonly<{
      name: "Transformation Removal Requested";
      adaptationId: string;
      componentType: "remove_scaffold_button";
    }>
  | Readonly<{
      name: "Adaptation Step Failed";
      componentType: "resource_adapter_dialog";
      adaptationId: string;
      jobId: string;
      jobKind: WorksheetScaffoldingJobKind;
    }>
  | Readonly<{
      name: "Adapted Resource Downloaded" | "Original Resource Downloaded";
      adaptationId: string;
      componentType: "download_menu_item";
      format: "docx";
      lessonSlug: string;
      subjectSlug: string;
      keyStageSlug: string;
      yearGroupSlug: string;
      /** A list because Avo shares Resource Type with OWA's multi-resource downloads. */
      resourceType: readonly ["worksheet"];
    }>
  | Readonly<{
      name: "Transformation Preview Displayed";
      componentType: "resource_adapter_dialog";
      adaptationId: string;
      attemptId: string;
      transformationKind: string;
      supportLevel?: SupportLevel;
    }>
  | Readonly<{
      name: "Content Guidance Displayed";
      componentType: "resource_adapter_dialog";
      adaptationId: string;
      attemptId: string;
      transformationKind: string;
      moderationCategories: readonly string[];
    }>
  | Readonly<{
      name: "Scaffold Withheld";
      componentType: "resource_adapter_dialog";
      adaptationId: string;
      attemptId: string;
      transformationKind: string;
      safetyResult: WithheldSafetyResult;
      moderationCategories: readonly string[];
    }>
  | (Readonly<{
      name: "Adaptation Request Failed";
      componentType: "resource_adapter_dialog";
      adaptationId?: string;
    }> &
      AdaptationRequest)
  | (Readonly<{
      name: "Usage Limit Reached";
      componentType: "resource_adapter_dialog";
      adaptationId?: string;
      limitKind: UsageLimitKind;
    }> &
      AdaptationRequest)
  | Readonly<{
      name: "Monthly Allowance Displayed";
      componentType: "resource_adapter_dialog";
      allowanceLimit: number;
      allowanceRemaining: number;
    }>
  | Readonly<{
      name: "Resource Adapter Terms Accepted";
      componentType: "accept_terms_button";
      termsVersion: number;
    }>
  | Readonly<{
      name: "Resource Adapter Closed";
      componentType: "resource_adapter_dialog";
    }>;

export type ResourceAdapterAnalyticsEvent = CapabilityAnalyticsEvent &
  Readonly<{ capabilityId: ResourceAdapterCapabilityId; packageVersion: string }>;

export type ResourceAdapterAnalyticsHandler = (
  event: ResourceAdapterAnalyticsEvent,
) => void | Promise<void>;

export type TrackAnalyticsEvent = (event: CapabilityAnalyticsEvent) => void;

/** The lesson page's "Adapt with AI" menu, before any dialog opens. */
type LessonAiMenuEvent =
  | Readonly<{ name: "Lesson AI Menu Opened"; componentType: "adapt_with_ai_button" }>
  | Readonly<{
      name: "Resource Adapter Opened";
      componentType: "lesson_ai_menu_item";
      capabilityId: ResourceAdapterCapabilityId;
    }>
  | Readonly<{
      name: "Teaching Materials Selected";
      componentType: "lesson_ai_menu_item";
      teachingMaterialType: TeachingMaterial["analyticsType"];
    }>
  | Readonly<{ name: "About Oak AI Selected"; componentType: "lesson_ai_menu_item" }>
  | Readonly<{
      name: "Adapt Onboarding Selected";
      componentType: "lesson_ai_menu_item";
      accountState: "needsSetup" | "signedOut";
    }>;

export type LessonAiMenuAnalyticsEvent = LessonAiMenuEvent &
  Readonly<{ packageVersion: string }>;

export type LessonAiMenuAnalyticsHandler = (
  event: LessonAiMenuAnalyticsEvent,
) => void | Promise<void>;

/** Host failures, including rejected promises, must not interrupt the teacher. */
export function sendToHost<TEvent>(
  onAnalyticsEvent: ((event: TEvent) => void | Promise<void>) | undefined,
  event: TEvent,
  onError: ResourceAdapterErrorHandler | undefined,
): void {
  if (onAnalyticsEvent === undefined) return;
  try {
    void Promise.resolve(onAnalyticsEvent(event)).catch((error: unknown) =>
      reportToHost(onError, error),
    );
  } catch (error) {
    reportToHost(onError, error);
  }
}

export function createAnalyticsTracker(
  capabilityId: ResourceAdapterCapabilityId,
  onAnalyticsEvent: ResourceAdapterAnalyticsHandler | undefined,
  onError: ResourceAdapterErrorHandler | undefined,
): TrackAnalyticsEvent {
  return (event) =>
    sendToHost(
      onAnalyticsEvent,
      { ...event, capabilityId, packageVersion: __RESOURCE_ADAPTER_VERSION__ },
      onError,
    );
}

export type TrackLessonAiMenuEvent = (event: LessonAiMenuEvent) => void;

export function createLessonAiMenuTracker(
  onAnalyticsEvent: LessonAiMenuAnalyticsHandler | undefined,
  onError: ResourceAdapterErrorHandler | undefined,
): TrackLessonAiMenuEvent {
  return (event) =>
    sendToHost(
      onAnalyticsEvent,
      { ...event, packageVersion: __RESOURCE_ADAPTER_VERSION__ },
      onError,
    );
}
