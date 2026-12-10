import type { PromptTemplate } from "@oaknational/resource-adapter-ai";
import type { LessonEligibilityFacts } from "@oaknational/resource-adapter-curriculum";
import type { TransformationInput } from "@oaknational/resource-adapter-contracts/internal";
import type { TransformationStatus } from "@oaknational/resource-adapter-dev-api-contracts";
import type { ResourceDocument, ResourceNode } from "@oaknational/resource-document";
import type { z } from "zod";

import type { TransformationModelRole } from "../ai/model-roles";
import type { LessonFactsContext, LessonIdentityContext } from "../rules/context";
import type { Rule } from "../rules/rule";
import type { TransformationContribution } from "./contributions/contribution";
import type { OakMaterialRequirement } from "../oak-material/material";
import type { SupportLevel, SupportLevelOptions } from "./support-level";

export type { TransformationStatus };

/** What a transformation reads and changes. Node types also drive target pickers. */
export type TransformationTarget =
  | Readonly<{ scope: "document" }>
  | Readonly<{
      nodeTypes: readonly [ResourceNode["type"], ...ResourceNode["type"][]];
      scope: "node";
    }>;

/** How one produced document participates in an adaptation. */
export type TransformationOutput = "companion-document" | "revised-resource";

/**
 * What a transformation produces, in order. A transformation may revise the
 * resource, produce documents alongside it, or both, and execution must match this exactly.
 */
export type TransformationOutputs = readonly [
  TransformationOutput,
  ...TransformationOutput[],
];

/** The barrier a scaffold addresses, which is how a teacher chooses one. */
export type PupilBarrier =
  | "cognitive-flexibility"
  | "gaps-in-knowledge"
  | "inhibitory-control"
  | "language-of-instruction"
  | "processing"
  | "working-memory";

export type TransformationParams = Readonly<Record<string, unknown>>;
export type TransformationParamsSchema = z.ZodType<TransformationParams>;

type SuggestionDescription = Readonly<{
  /** Explains the change in terms useful to an agent choosing between kinds. */
  description: string;
}>;

/** The suggestion agent offers the kind where the resource gives it a reason. */
export type ChosenSuggestionGuidance = SuggestionDescription &
  Readonly<{
    /** Evidence in the current resource that makes this change useful. */
    useWhen: string;
    /** Evidence that the change would duplicate support or lower the task's ambition. */
    avoidWhen: string;
  }>;

/** Offered at every eligible target without asking the suggestion agent. */
export type AlwaysOfferedSuggestionGuidance = SuggestionDescription &
  Readonly<{
    offer: "always";
    /** Shown to the teacher with every offer. */
    reason: string;
  }>;

export type TransformationSuggestionGuidance =
  AlwaysOfferedSuggestionGuidance | ChosenSuggestionGuidance;

/** Documents one run produced, in the order the definition declares. */
export type TransformationDocuments = readonly [
  ResourceDocument,
  ...ResourceDocument[],
];

/** How a transformation produces its output. */
export type TransformationExecution =
  | Readonly<{
      apply: (
        document: ResourceDocument,
        context: Readonly<{
          params: TransformationParams;
          supportLevel?: SupportLevel | undefined;
          targetNode?: ResourceNode | undefined;
        }>,
      ) => TransformationDocuments;
      strategy: "deterministic";
    }>
  | Readonly<{
      /** Absent only while a prompt is a draft experiment. */
      contribution?: TransformationContribution;
      prompt: PromptTemplate;
      /** Defaults to `DEFAULT_TRANSFORMATION_ROLE`. */
      role?: TransformationModelRole;
      strategy: "model";
    }>;

/** What a listing knows about the work in progress when it filters kinds. */
export type AppliedTransformationSummary = Readonly<{
  contributionId?: string | undefined;
  kind: string;
  params: TransformationParams;
  targetBlockId?: string | undefined;
}>;

export type TransformationAvailabilityContext = Readonly<{
  /** Work the teacher has asked for and that has not failed, oldest first. */
  appliedTransformations: readonly AppliedTransformationSummary[];
  capabilityId: string;
  /** The adaptation head: the document a new transformation would read. */
  document: ResourceDocument;
  facts: LessonEligibilityFacts | null;
  lesson: LessonIdentityContext["lesson"];
  /** Set when listing the kinds offered against one node. */
  targetBlockId?: string | undefined;
}>;

/** Each rule sees the definition as earlier rules have narrowed it. */
export type TransformationRuleContext = TransformationAvailabilityContext &
  Readonly<{ definition: TransformationDefinition }>;

/**
 * A matching narrowing rule removes its levels, and refuses only if none would
 * remain. It reads only the lesson, so every target is offered the same choices.
 */
export type NarrowingRule = Rule<LessonFactsContext> &
  Readonly<{ removesSupportLevels: readonly [SupportLevel, ...SupportLevel[]] }>;

export type TransformationRule =
  | (Rule<TransformationRuleContext> & Readonly<{ removesSupportLevels?: never }>)
  | NarrowingRule;

export type TransformationDefinition<
  TKind extends string = string,
  TParamsSchema extends TransformationParamsSchema = TransformationParamsSchema,
  TTarget extends TransformationTarget = TransformationTarget,
  TExecution extends TransformationExecution = TransformationExecution,
> = Readonly<{
  /** Absent for a transformation that addresses no particular barrier. */
  barriers?: readonly PupilBarrier[];
  execution: TExecution;
  inputs?: readonly TransformationInput[];
  /** Kinds that may not share a target with this one. Declared on both sides. */
  excludes?: readonly string[];
  /** Kind-specific rules, checked in order after the common rules. */
  rules: readonly TransformationRule[];
  /** Keys `transformations.kind` and `suggested_transformations.kind`. */
  kind: TKind;
  /** Teacher-facing. */
  label: string;
  /** Labels the scaffold in the scaffolding view; never written into the worksheet. */
  name?: string;
  /** Oak lesson material this definition selectively consumes. */
  materialRequirements?: readonly OakMaterialRequirement[];
  outputs: TransformationOutputs;
  /** Validates `transformations.params`. Derived by `defineTransformation`. */
  params: TParamsSchema;
  /** Only `active` is offered: a draft is unfinished, a retired kind withdrawn. */
  status: TransformationStatus;
  suggestion: TransformationSuggestionGuidance;
  /** Weakest first; absent when support level does not apply. */
  supportLevels?: SupportLevelOptions;
  target: TTarget;
}>;

export type AvailableTransformation = Readonly<{
  barriers?: readonly PupilBarrier[] | undefined;
  inputs?: readonly TransformationInput[] | undefined;
  kind: string;
  label: string;
  outputs: TransformationOutputs;
  suggestion: TransformationSuggestionGuidance;
  target: TransformationTarget;
}>;
