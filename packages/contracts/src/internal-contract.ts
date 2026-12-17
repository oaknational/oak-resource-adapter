import * as z from "zod/mini";

import type { ResourceDocument } from "@oaknational/resource-document";

import { lessonContextSchema } from "./v1.js";

/**
 * Browser-safe wire contracts for the unversioned internal API used by
 * Resource Adapter-owned clients. Keep request and response schemas, along
 * with their inferred types, in this module. Server contexts, service
 * boundaries, and routers belong in `internal-server.ts`; host-facing
 * versioned contracts belong in `v1.ts`.
 *
 * `ui` imports this module, so it ships in OWA's bundle: it uses `zod/mini`,
 * and dev-only schemas belong in `dev-api-contracts`.
 */
export const resourceAdapterFeatureFlagsResponseSchema = z.readonly(
  z.array(z.string().check(z.minLength(1))),
);

export type ResourceAdapterFeatureFlagsResponse = z.infer<
  typeof resourceAdapterFeatureFlagsResponseSchema
>;

const internalIdSchema = z.uuid();

/** One scale shared by every transformation, so a teacher can compare across them. */
export const supportLevels = ["low", "mid", "high"] as const;

export type SupportLevel = (typeof supportLevels)[number];

export const worksheetScaffoldingJobKinds = [
  "suggestions.apply",
  "suggestions.generate",
  "transformations.remove",
  "transformations.retry",
  "transformations.dismiss",
] as const;

export type WorksheetScaffoldingJobKind = (typeof worksheetScaffoldingJobKinds)[number];

// Suggestion generation writes suggestions, never the head document.
export const documentChangingJobKinds: readonly WorksheetScaffoldingJobKind[] =
  worksheetScaffoldingJobKinds.filter((kind) => kind !== "suggestions.generate");

export const worksheetScaffoldingOpenRequestSchema = z.object({
  lesson: lessonContextSchema,
  /** The adaptation the teacher chose not to resume. Abandoned before the new one opens. */
  replacing: z.optional(
    z.object({
      adaptationId: internalIdSchema,
      requestId: internalIdSchema,
    }),
  ),
  /** Without this, an open that would spend a limited teacher's adaptation asks first. */
  spendConfirmed: z.optional(z.literal(true)),
});

export const worksheetScaffoldingGetRequestSchema = z.object({
  adaptationId: internalIdSchema,
});

export const worksheetScaffoldingApplyRequestSchema = z.object({
  adaptationId: internalIdSchema,
  params: z.optional(z.record(z.string(), z.json())),
  suggestionId: internalIdSchema,
});

export const worksheetScaffoldingReviewRequestSchema = z.object({
  adaptationId: internalIdSchema,
  attemptId: internalIdSchema,
});

export const worksheetScaffoldingRetryTransformationRequestSchema = z.object({
  adaptationId: internalIdSchema,
  attemptId: internalIdSchema,
  /** A fresh identifier for each deliberate retry; transport replays reuse it. */
  requestId: internalIdSchema,
});

export const worksheetScaffoldingRetrySuggestionsRequestSchema = z.object({
  adaptationId: internalIdSchema,
  requestId: internalIdSchema,
});

export const worksheetScaffoldingDismissRequestSchema = z.object({
  adaptationId: internalIdSchema,
  targetBlockId: z.nullable(z.string().check(z.minLength(1))),
});

export const worksheetScaffoldingRemoveRequestSchema = z.object({
  adaptationId: internalIdSchema,
  contributionId: internalIdSchema,
});

export type WorksheetScaffoldingOpenRequest = z.infer<
  typeof worksheetScaffoldingOpenRequestSchema
>;
export type WorksheetScaffoldingGetRequest = z.infer<
  typeof worksheetScaffoldingGetRequestSchema
>;
export type WorksheetScaffoldingApplyRequest = z.infer<
  typeof worksheetScaffoldingApplyRequestSchema
>;
export type WorksheetScaffoldingReviewRequest = z.infer<
  typeof worksheetScaffoldingReviewRequestSchema
>;
export type WorksheetScaffoldingRetryTransformationRequest = z.infer<
  typeof worksheetScaffoldingRetryTransformationRequestSchema
>;
export type WorksheetScaffoldingRetrySuggestionsRequest = z.infer<
  typeof worksheetScaffoldingRetrySuggestionsRequestSchema
>;
export type WorksheetScaffoldingDismissRequest = z.infer<
  typeof worksheetScaffoldingDismissRequestSchema
>;
export type WorksheetScaffoldingRemoveRequest = z.infer<
  typeof worksheetScaffoldingRemoveRequestSchema
>;

/** Unfinished work the teacher can be offered back before a new adaptation opens. */
export type WorksheetScaffoldingResumable = Readonly<{
  adaptationId: string;
  pendingScaffoldCount: number;
  scaffoldCount: number;
  updatedAt: string;
}>;

/**
 * `reopened` returns the teacher's latest adaptation of the lesson that has no
 * scaffolds in its head, so closing and reopening the dialog keeps its suggestions.
 * While model invocation is paused, a request to start again returns the
 * adaptation it would have replaced, unchanged.
 */
export type WorksheetScaffoldingEntryOutcome =
  | Readonly<{ outcome: "opened"; state: WorksheetScaffoldingState }>
  | Readonly<{ outcome: "reopened"; state: WorksheetScaffoldingState }>
  | Readonly<{ outcome: "resumable"; resumable: WorksheetScaffoldingResumable }>
  | Readonly<{
      outcome: "usageLimitReached";
      usageLimit: UsageLimitReached<"adapted_resources_month">;
    }>;

/**
 * `needsSetup`: the teacher has not completed OWA onboarding.
 * `needsTerms`: the teacher has not accepted the current version of ORA's terms.
 * `modelInvocationPaused`: Oak has paused ORA. Nothing was opened or spent.
 * `needsSpendConfirmation`: opening would spend one of a limited teacher's
 * adaptations and the request did not set `spendConfirmed`. Nothing was spent.
 * `allowance` is read after any use the request spent.
 */
export type WorksheetScaffoldingEntry =
  | Readonly<{ outcome: "needsSetup" }>
  | Readonly<{ outcome: "needsTerms" }>
  | Readonly<{ outcome: "modelInvocationPaused" }>
  | Readonly<{ outcome: "needsSpendConfirmation"; allowance: LimitedTeacherAllowance }>
  | (WorksheetScaffoldingEntryOutcome & Readonly<{ allowance: TeacherAllowance }>);

export const transformationInputSchema = z.readonly(
  z.object({
    id: z.string(),
    kind: z.literal("choice"),
    label: z.string(),
    options: z.readonly(
      z.array(
        z.readonly(
          z.object({
            description: z.string(),
            label: z.string(),
            value: z.string(),
          }),
        ),
      ),
    ),
  }),
);
export type TransformationInput = z.infer<typeof transformationInputSchema>;

export const worksheetDownloadAvailabilitySchema = z.enum([
  "available",
  "original",
  "review",
  "busy",
  "unavailable",
]);
export type WorksheetDownloadAvailability = z.infer<
  typeof worksheetDownloadAvailabilitySchema
>;

export const worksheetExportFormats = ["docx"] as const;
export type WorksheetExportFormat = (typeof worksheetExportFormats)[number];

export const worksheetExportVariants = ["scaffolded", "original"] as const;
export type WorksheetExportVariant = (typeof worksheetExportVariants)[number];

export const worksheetExportRequestSchema = z.strictObject({
  adaptationId: internalIdSchema,
  resourceDocumentId: internalIdSchema,
  format: z.enum(worksheetExportFormats),
  variant: z.enum(worksheetExportVariants),
});
export type WorksheetExportRequest = z.infer<typeof worksheetExportRequestSchema>;
export type WorksheetExportResult = Readonly<{
  artifactId: string;
}>;

export const usageLimitKinds = ["model_jobs_24h", "adapted_resources_month"] as const;

export type UsageLimitKind = (typeof usageLimitKinds)[number];

export type UsageLimitReached<TKind extends UsageLimitKind = UsageLimitKind> =
  Readonly<{
    kind: TKind;
    /** Earliest retry time in ISO format; another request can consume the freed allowance. */
    retryAt: string;
  }>;

export type ModelInvocationPaused = Readonly<{ kind: "model_invocation_paused" }>;

/**
 * Whether the teacher has accepted the current version of ORA's terms. From
 * `terms.accept`, false means the version they were shown is out of date.
 */
export type TermsState = Readonly<{ accepted: boolean }>;

/** The version of the terms the teacher was shown. */
export const termsAcceptRequestSchema = z.object({
  version: z.number().check(z.int(), z.positive()),
});
export type TermsAcceptRequest = z.infer<typeof termsAcceptRequestSchema>;

export type LimitedTeacherAllowance = Readonly<{
  tier: "limited";
  limit: number;
  remaining: number;
  resetsAt: string;
}>;

export type TeacherAllowance = Readonly<{ tier: "full" }> | LimitedTeacherAllowance;

export type ContentGuidance = Readonly<{ category: string; label: string }>;

export const withheldSafetyResults = ["highly-sensitive", "toxic"] as const;

export type WithheldSafetyResult = (typeof withheldSafetyResults)[number];

/** A generated scaffold that moderation kept off the worksheet. */
export type WithheldScaffold = Readonly<{
  attemptId: string;
  kind: string;
  moderationCategories: readonly string[];
  safetyResult: WithheldSafetyResult;
  targetBlockId: string | null;
}>;

export type WorksheetScaffoldingState = Readonly<{
  adaptationId: string;
  /** A refusal for this request; null does not imply remaining allowance. */
  modelWorkBlocked: UsageLimitReached<"model_jobs_24h"> | ModelInvocationPaused | null;
  document: ResourceDocument;
  resourceDocumentId: string;
  downloadAvailability: WorksheetDownloadAvailability;
  job: null | Readonly<{
    /** The attempt a failed scaffold job ran, which a retry can run again. */
    attemptId?: string;
    failureMessage: string | null;
    id: string;
    kind: WorksheetScaffoldingJobKind;
    status: "failed" | "queued" | "running" | "succeeded";
  }>;
  /** The generated revision at the head, while the teacher has yet to decide on it. */
  pendingReview: null | Readonly<{
    attemptId: string;
    /** Areas moderation asked the teacher to check before using the scaffold. */
    contentGuidance: readonly ContentGuidance[];
    contributionId: string;
    kind: string;
    label: string;
    reason: string;
    supportLevel: SupportLevel | null;
    targetBlockId: string | null;
  }>;
  /** The latest scaffold moderation withheld, until other work happens on this worksheet. */
  withheld: WithheldScaffold | null;
  /** Short names for the scaffolds in the document, keyed by contribution ID. */
  scaffoldNames: Readonly<Record<string, string>>;
  suggestions: readonly Readonly<{
    id: string;
    inputs?: readonly TransformationInput[];
    kind: string;
    label: string;
    params: Readonly<NonNullable<WorksheetScaffoldingApplyRequest["params"]>>;
    reason: string;
    targetBlockId: string | null;
  }>[];
}>;
