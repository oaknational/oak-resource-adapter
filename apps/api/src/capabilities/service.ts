import { raLogger } from "@oaknational/resource-adapter-logger";
import { originalResourceDocuments } from "@oaknational/resource-adapter-original-resource-documents";

import type {
  LessonContext,
  ResourceAdapterCapabilitiesRequest,
  ResourceAdapterCapabilitiesResponse,
  ResourceAdapterCapability,
  ResourceAdapterCapabilityAvailabilityRequest,
  ResourceAdapterCapabilityAvailabilityResponse,
} from "@oaknational/resource-adapter-contracts";
import type { ResourceAdapterAuthenticatedTeacher } from "@oaknational/resource-adapter-contracts/server";

import { getFeatureFlagService } from "../feature-flags/service";
import type { FeatureFlagServiceType, FeatureFlagTarget } from "../feature-flags/types";
import { lessonRefusal, type LessonRefusal } from "../lesson-rules";
import { readLessonFacts } from "../curriculum/read-lesson-facts";
import { firstRefusal, type RuleRefusal } from "../rules/rule";
import { teachingMaterialsFor } from "../teaching-materials";
import type { TeacherAccess } from "../teacher-access/access";
import {
  teacherAccessResolver,
  type TeacherAccessResolver,
} from "../teacher-access/resolver";
import { capabilityDefinitions } from "./registry";
import type { CapabilityDefinition, EligibilityContext } from "./types";

export type EligibilityContextReader = (
  lesson: LessonContext,
) => Promise<EligibilityContext>;

const log = raLogger("capabilities");

export type CapabilityRefusal = RuleRefusal<
  "capability",
  CapabilityDefinition["rules"][number]
>;

export type EligibilityExplanation = Readonly<{
  lesson: LessonRefusal | null;
  /** Empty when the lesson is refused: capability rules are not checked. */
  capabilities: readonly Readonly<{ id: string; refusal: CapabilityRefusal | null }>[];
}>;

export function explainEligibility(
  definitions: ReadonlyArray<CapabilityDefinition>,
  context: EligibilityContext,
  teacher: Pick<TeacherAccess, "inCopyrightRegion"> | undefined,
): EligibilityExplanation {
  const lesson = lessonRefusal({ ...context, teacher });
  return {
    lesson,
    capabilities:
      lesson === null
        ? definitions.map(({ id, rules }) => ({
            id,
            refusal: firstRefusal("capability", rules, context),
          }))
        : [],
  };
}

export function evaluateCapabilities(
  definitions: ReadonlyArray<CapabilityDefinition>,
  context: EligibilityContext,
  teacher: Pick<TeacherAccess, "inCopyrightRegion"> | undefined,
): Pick<ResourceAdapterCapabilitiesResponse, "capabilities"> {
  const { lessonSlug, programmeSlug } = context.lesson;
  const explanation = explainEligibility(definitions, context, teacher);
  if (explanation.lesson !== null) {
    log.info(
      { lessonSlug, programmeSlug, refusal: explanation.lesson },
      "lesson refused",
    );
    return { capabilities: [] };
  }
  const offered = new Set<string>();
  for (const { id, refusal } of explanation.capabilities) {
    if (refusal === null) {
      offered.add(id);
    } else {
      log.info(
        { lessonSlug, programmeSlug, capabilityId: id, refusal },
        "capability refused",
      );
    }
  }
  return {
    capabilities: definitions
      .filter(({ id }) => offered.has(id))
      .map(({ id, label, resourceType }) => ({ id, label, resourceType })),
  };
}

/** `originalFileResourceTypes` is caller-supplied, not resolved from Oak. */
export const readEligibilityContext: EligibilityContextReader = async (lesson) => ({
  lesson,
  facts: await readLessonFacts(lesson),
  originalFileResourceTypes: lesson.availableResources,
  extractedResourceTypes: await originalResourceDocuments.listExtractedResourceTypes({
    source: "oak",
    lessonSlug: lesson.lessonSlug,
    programmeSlug: lesson.programmeSlug,
  }),
});

export type CapabilityFlags = Pick<FeatureFlagServiceType, "getEnabledFlags">;

type FlaggedDefinitions = Readonly<{
  modelInvocationPaused: boolean;
  definitions: readonly CapabilityDefinition[];
}>;

async function flaggedDefinitions(
  flags: CapabilityFlags,
  target: FeatureFlagTarget,
): Promise<FlaggedDefinitions> {
  const enabled = await flags.getEnabledFlags(target);
  if (enabled.includes("model-invocation-paused")) {
    return { modelInvocationPaused: true, definitions: [] };
  }
  const definitions: readonly CapabilityDefinition[] =
    Object.values(capabilityDefinitions);
  return {
    modelInvocationPaused: false,
    definitions: definitions.filter(
      ({ featureFlag }) => featureFlag === undefined || enabled.includes(featureFlag),
    ),
  };
}

export type LessonOffer =
  | Readonly<{ outcome: "needsSetup"; definitions: readonly CapabilityDefinition[] }>
  | Readonly<{
      outcome: "ready";
      modelInvocationPaused: boolean;
      teacher: TeacherAccess;
      capabilities: readonly ResourceAdapterCapability[];
      context: EligibilityContext;
    }>;

/** The rules every signed-in lesson entry point applies. */
export async function resolveLessonOffer(
  lesson: LessonContext,
  target: ResourceAdapterAuthenticatedTeacher,
  readContext: EligibilityContextReader = readEligibilityContext,
  access: Pick<TeacherAccessResolver, "resolve"> = teacherAccessResolver,
  flags: CapabilityFlags = getFeatureFlagService(),
): Promise<LessonOffer> {
  const [teacher, { modelInvocationPaused, definitions }] = await Promise.all([
    access.resolve(target.teacherId),
    flaggedDefinitions(flags, target),
  ]);
  if (!teacher.onboarded) {
    return { outcome: "needsSetup", definitions };
  }
  const context = await readContext(lesson);
  return {
    outcome: "ready",
    modelInvocationPaused,
    teacher,
    capabilities: evaluateCapabilities(definitions, context, teacher).capabilities,
    context,
  };
}

function isAvailable(
  capabilities: readonly ResourceAdapterCapability[],
  supportedCapabilityIds: readonly string[] | undefined,
): boolean {
  return capabilities.some(
    ({ id }) =>
      supportedCapabilityIds === undefined || supportedCapabilityIds.includes(id),
  );
}

export async function getCapabilities(
  { supportedCapabilityIds, ...lesson }: ResourceAdapterCapabilitiesRequest,
  target: ResourceAdapterAuthenticatedTeacher,
  readContext: EligibilityContextReader = readEligibilityContext,
  access: Pick<TeacherAccessResolver, "resolve"> = teacherAccessResolver,
  flags: CapabilityFlags = getFeatureFlagService(),
): Promise<ResourceAdapterCapabilitiesResponse> {
  const offer = await resolveLessonOffer(lesson, target, readContext, access, flags);
  if (offer.outcome === "needsSetup") {
    const context = await readContext(lesson);
    return {
      account: { state: "needsSetup" },
      capabilities: [],
      available: isAvailable(
        evaluateCapabilities(offer.definitions, context, undefined).capabilities,
        supportedCapabilityIds,
      ),
      teachingMaterials: teachingMaterialsFor(context),
    };
  }
  const { teacher, capabilities, context } = offer;
  return {
    account: {
      state: "ready",
      tier: teacher.tier,
      inCopyrightRegion: teacher.inCopyrightRegion,
    },
    capabilities,
    available: isAvailable(capabilities, supportedCapabilityIds),
    teachingMaterials: teachingMaterialsFor(context),
  };
}

export async function hasCapabilities(
  { supportedCapabilityIds, ...lesson }: ResourceAdapterCapabilityAvailabilityRequest,
  readContext: EligibilityContextReader = readEligibilityContext,
  flags: CapabilityFlags = getFeatureFlagService(),
): Promise<ResourceAdapterCapabilityAvailabilityResponse> {
  const [context, { definitions }] = await Promise.all([
    readContext(lesson),
    flaggedDefinitions(flags, null),
  ]);
  const { capabilities } = evaluateCapabilities(definitions, context, undefined);
  return {
    available: isAvailable(capabilities, supportedCapabilityIds),
    teachingMaterials: teachingMaterialsFor(context),
  };
}
