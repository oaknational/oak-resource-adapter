import { isModelInvocationError } from "@oaknational/resource-adapter-ai";
import { CurriculumError } from "@oaknational/resource-adapter-curriculum";
import { readDatabaseErrorCode } from "@oaknational/resource-adapter-db";
import { raLogger, redactedError } from "@oaknational/resource-adapter-logger";
import { DrizzleQueryError } from "drizzle-orm";
import { FatalError, getStepMetadata, RetryableError } from "workflow";
import { ZodError } from "zod";

import { ScaffoldModerationError } from "../worksheet-scaffolding/moderate-scaffold";
import { JobInvariantError } from "./domain";

const log = raLogger("jobs");

function failureReason(error: unknown): string {
  if (error instanceof JobInvariantError) return error.message;
  if (error instanceof ScaffoldModerationError) return `moderation ${error.reason}`;
  if (isModelInvocationError(error)) return `model ${error.code}`;
  if (error instanceof CurriculumError) return `curriculum ${error.code}`;
  if (error instanceof ZodError) return "validation failed";
  if (error instanceof DrizzleQueryError) {
    const code = readDatabaseErrorCode(error);
    return code && /^[0-9A-Z]{5}$/.test(code)
      ? `SQLSTATE ${code}`
      : "database query failed";
  }
  return "unexpected error";
}

function workflowError(original: unknown, message: string): Error {
  if (FatalError.is(original)) return new FatalError(message);
  if (RetryableError.is(original)) {
    return new RetryableError(message, { retryAfter: original.retryAfter });
  }
  return new Error(message);
}

/** Workflow logs even retried exceptions, including query parameters in driver messages. */
export async function withStepFailureReporting<T>(
  jobId: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const { attempt, maxAttempts, stepId, stepName } = getStepMetadata();
    const source =
      error instanceof Error && error.cause instanceof CurriculumError
        ? error.cause
        : error;
    const reason = failureReason(source);
    const message = `Job step ${stepName} failed: ${reason}${reason.endsWith(".") ? "" : "."}`;
    const fatal = FatalError.is(error);
    const failure = redactedError(source, workflowError(error, message));

    if (fatal || attempt >= maxAttempts) {
      log.error(failure, {
        report: true,
        context: {
          jobId,
          stepId,
          stepName,
          attempt,
          ...(source instanceof CurriculumError && source.diagnostics),
        },
        fingerprint: ["job", stepName, reason],
      });
    }
    throw failure;
  }
}
