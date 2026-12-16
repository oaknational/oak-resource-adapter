import { redactedError } from "@oaknational/resource-adapter-logger";
import { z } from "zod";

import { CurriculumError, type CurriculumDiagnostics } from "./errors.js";
import {
  LESSON_BY_SLUG_QUERY,
  LESSON_ELIGIBILITY_FACTS_QUERY,
} from "./lesson/lesson-query.js";

// Record keys in Zod paths can be response data. Trust the static query names
// and the fields we read inside Oak's JSON columns and download response.
const queryNames = new Set(
  [LESSON_BY_SLUG_QUERY, LESSON_ELIGIBILITY_FACTS_QUERY].flatMap(
    (query) => query.match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? [],
  ),
);
const fields = new Set([
  ...queryNames,
  "data",
  "url",
  "examboard",
  "keystage",
  "subject",
  "tier",
  "title",
  "contentguidance_label",
  "key_learning_point",
  "keyword",
  "description",
  "misconception",
  "response",
  "asset_uid",
  "asset_object",
  "pdf",
  "bucket_name",
  "bucket_path",
  "google_drive",
  "google_slide",
  "quiz_object",
  "quiz",
  "quiz_answers",
]);

function validationDiagnostics(error: z.ZodError): CurriculumDiagnostics {
  return {
    validationIssues: error.issues.slice(0, 5).map(({ code, path }) => {
      const parts = path.map((key) => {
        if (typeof key === "number") return "[]";
        return typeof key === "string" && fields.has(key) ? key : "?";
      });
      return [code, ...parts].join(".");
    }),
  };
}

const hasuraExtensions = z.object({
  code: z
    .enum([
      "validation-failed",
      "access-denied",
      "permission-denied",
      "invalid-jwt",
      "invalid-headers",
      "parse-failed",
      "unexpected",
    ])
    .optional()
    .catch(undefined),
  path: z.string().max(256).optional().catch(undefined),
});

export function hasuraDiagnostics(error: unknown): CurriculumDiagnostics {
  const result = z.object({ extensions: hasuraExtensions }).safeParse(error);
  if (!result.success) return {};
  const { code, path } = result.data.extensions;
  const safePath =
    path?.startsWith("$.") &&
    path
      .slice(2)
      .split(".")
      .every(
        (part) => part === "selectionSet" || part === "args" || queryNames.has(part),
      );
  return {
    ...(code && { hasuraCode: code }),
    ...(path && safePath && { hasuraPath: path }),
  };
}

export function curriculumErrorForLog(error: CurriculumError): CurriculumError {
  const { code } = error;
  return redactedError(
    error.cause instanceof Error ? error.cause : error,
    new CurriculumError(`Oak curriculum request failed: ${code}.`, { code }),
  );
}

export function toCurriculumError(error: unknown): CurriculumError {
  if (error instanceof CurriculumError) {
    return error;
  }

  if (error instanceof z.ZodError) {
    return new CurriculumError("Oak answered in a shape this package cannot read.", {
      cause: error,
      code: "malformed-response",
      diagnostics: validationDiagnostics(error),
    });
  }

  return new CurriculumError("Oak failed in an unrecognised way.", {
    cause: error,
    code: "upstream-unavailable",
  });
}
