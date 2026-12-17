import { raLogger } from "@oaknational/resource-adapter-logger";
import { z } from "zod";

import {
  resolveOakCurriculumConfig,
  type OakCurriculumConfig,
  type ResolvedOakCurriculumConfig,
} from "../config.js";
import { distinctSorted } from "../distinct-sorted.js";
import { curriculumErrorForLog, toCurriculumError } from "../diagnostics.js";
import { CurriculumError } from "../errors.js";
import { executeHasuraQuery } from "../hasura.js";
import { lessonNotFound, validateLessonIdentity } from "./lesson-identity.js";
import {
  LESSON_BY_SLUG_QUERY,
  LESSON_ELIGIBILITY_FACTS_QUERY,
} from "./lesson-query.js";
import {
  assetsRowSchema,
  browseRowSchema,
  combineRestrictionLevels,
  contentRowSchema,
  eligibilityContentRowSchema,
  restrictionRowSchema,
  eligibilityBrowseRowSchema,
  subjectMembershipRowSchema,
} from "./lesson-schema.js";
import type {
  Lesson,
  LessonIdentity,
  LessonRepository,
  LessonEligibilityFacts,
} from "./lesson.js";

const log = raLogger("curriculum");

const responseSchema = z.object({
  data: z.object({
    assets: z.array(z.unknown()),
    browseData: z.array(z.unknown()),
    content: z.array(z.unknown()),
    subjectMemberships: z.array(subjectMembershipRowSchema),
  }),
});

const eligibilityFactsResponseSchema = z.object({
  data: z.object({
    browseData: z.array(eligibilityBrowseRowSchema),
    restrictionLevels: z.array(restrictionRowSchema),
    content: z.array(eligibilityContentRowSchema),
  }),
});

export function createOakLessonRepository(
  config: OakCurriculumConfig,
  { reportFailures = true } = {},
): LessonRepository {
  const resolvedConfig = resolveOakCurriculumConfig(config);

  return {
    async fetch(identity: LessonIdentity): Promise<Lesson> {
      validateLessonIdentity(identity);

      try {
        return await fetchLesson(resolvedConfig, identity);
      } catch (error) {
        const curriculumError = toCurriculumError(error);
        if (reportFailures && curriculumError.code !== "not-found") {
          const { lessonSlug, programmeSlug } = identity;
          log.error(curriculumErrorForLog(curriculumError), {
            report: true,
            context: { lessonSlug, programmeSlug, ...curriculumError.diagnostics },
            fingerprint: ["curriculum", curriculumError.code],
          });
        }
        throw curriculumError;
      }
    },
  };
}

async function fetchLesson(
  config: ResolvedOakCurriculumConfig,
  identity: LessonIdentity,
): Promise<Lesson> {
  const response = responseSchema.parse(
    await executeHasuraQuery(config, {
      query: LESSON_BY_SLUG_QUERY,
      variables: {
        lessonSlug: identity.lessonSlug,
        programmeSlug: identity.programmeSlug,
      },
    }),
  );

  const placement = atMostOne(response.data.browseData, browseRowSchema, {
    identity,
    what: "placement",
  });
  if (placement === undefined) {
    throw lessonNotFound(identity);
  }

  const content = atMostOne(response.data.content, contentRowSchema, {
    identity,
    what: "lesson content",
  });
  if (content === undefined) {
    throw new CurriculumError(
      `Oak publishes lesson "${identity.lessonSlug}" in a programme but no content for it.`,
      { code: "malformed-response" },
    );
  }

  const assets = atMostOne(response.data.assets, assetsRowSchema, {
    identity,
    what: "set of resources",
  });

  return {
    identity,
    resources: assets?.resources ?? [],
    subjectSlugs: distinctSorted(response.data.subjectMemberships),
    ...placement,
    ...content,
  };
}

/**
 * A lesson can appear in a view more than once. Rows that agree once mapped
 * describe the same lesson; rows that disagree are an ambiguity to report
 * rather than one to resolve by picking the first.
 */
function atMostOne<Schema extends z.ZodType>(
  rows: readonly unknown[],
  schema: Schema,
  context: { identity: LessonIdentity; what: string },
): z.output<Schema> | undefined {
  const byValue = new Map<string, z.output<Schema>>();

  for (const row of rows) {
    const value = schema.parse(row) as z.output<Schema>;
    byValue.set(JSON.stringify(value), value);
  }

  if (byValue.size > 1) {
    throw new CurriculumError(
      `Oak publishes ${byValue.size} different answers for the ${context.what} of lesson "${context.identity.lessonSlug}" in programme "${context.identity.programmeSlug}".`,
      { code: "ambiguous-identity" },
    );
  }

  return byValue.values().next().value;
}

/** `null` when Oak publishes no such lesson in the programme. */
export function createOakLessonEligibilityFactsReader(config: OakCurriculumConfig) {
  const resolvedConfig = resolveOakCurriculumConfig(config);
  return async (identity: LessonIdentity): Promise<LessonEligibilityFacts | null> => {
    validateLessonIdentity(identity);
    try {
      const { data } = eligibilityFactsResponseSchema.parse(
        await executeHasuraQuery(resolvedConfig, {
          query: LESSON_ELIGIBILITY_FACTS_QUERY,
          variables: { lessonSlug: identity.lessonSlug },
        }),
      );
      const requestedProgrammeRow = data.browseData.find(
        (row) => row.programme_slug === identity.programmeSlug,
      );
      if (requestedProgrammeRow === undefined) {
        return null;
      }
      if (new Set(data.restrictionLevels.map((row) => JSON.stringify(row))).size > 1) {
        log.warn("Restriction rows disagree", {
          lessonSlug: identity.lessonSlug,
          programmeSlug: identity.programmeSlug,
          rowCount: data.restrictionLevels.length,
        });
      }
      return {
        lessonUid: requestedProgrammeRow.lesson_uid,
        programme: {
          subjectSlug: requestedProgrammeRow.subject_slug,
          keyStageSlug: requestedProgrammeRow.keystage_slug,
        },
        restrictionLevels: combineRestrictionLevels(data.restrictionLevels),
        subjectSlugs: distinctSorted(data.browseData.map((row) => row.subject_slug)),
        subjectCategories: distinctSorted(
          data.browseData.flatMap((row) => row.subject_categories),
        ),
        pePractical: data.browseData.some((row) => row.is_pe_practical === true),
        legacy: data.browseData.some((row) => row.is_legacy),
        contentGuidance: distinctSorted(data.content.flat()),
      };
    } catch (error) {
      throw toCurriculumError(error);
    }
  };
}
