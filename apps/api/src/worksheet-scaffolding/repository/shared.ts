import {
  getDatabaseClient,
  JobStatus,
  jobs,
  resourceDocuments,
  suggestedTransformations,
  transformationAttempts,
  transformationInputs,
  transformations,
} from "@oaknational/resource-adapter-db";
import type {
  SafetyResult,
  WithheldSafetyResult,
} from "@oaknational/resource-adapter-moderation";
import { and, eq, inArray, isNotNull, isNull, type SQLWrapper } from "drizzle-orm";
import type { ResourceDocument } from "@oaknational/resource-document";
import { parseResourceDocument } from "@oaknational/resource-document/parse";

import { JobNotRunningError } from "../../jobs/job-repository";

export const PRIMARY_SOURCE = "primary_source";

export function isPrimarySourceOf(transformationId: SQLWrapper | string) {
  return and(
    eq(transformationInputs.transformationId, transformationId),
    eq(transformationInputs.inputRole, PRIMARY_SOURCE),
    eq(transformationInputs.position, 0),
  );
}

export type Transaction = Parameters<
  Parameters<ReturnType<typeof getDatabaseClient>["transaction"]>[0]
>[0];

/** What moderation decided about an attempt's generated content. */
export type AttemptModeration<Result extends SafetyResult = SafetyResult> = Readonly<{
  result: Result;
  categories: readonly string[];
}>;

/** A result that lets the generated content reach the head. */
export type ShownModeration = AttemptModeration<
  Exclude<SafetyResult, WithheldSafetyResult>
>;

export type WithheldModeration = AttemptModeration<WithheldSafetyResult>;

export function moderationColumns(moderation: AttemptModeration | undefined) {
  return moderation === undefined
    ? {}
    : {
        moderationCategories: [...moderation.categories],
        moderationResult: moderation.result,
      };
}

/**
 * Locks the attempt's job row until the transaction ends and throws unless it is
 * still running, so a run that outlives its deadline writes nothing. The lock
 * makes a concurrent time-out wait rather than interleave with the write.
 */
export async function lockRunningJob(
  transaction: Transaction,
  attemptId: string,
): Promise<void> {
  // Not a join with `.for("update", { of: jobs })`: Drizzle schema-qualifies the
  // `OF` table, which Postgres rejects. FOR UPDATE here locks only the job row.
  const [row] = await transaction
    .select({ status: jobs.status })
    .from(jobs)
    .where(
      inArray(
        jobs.id,
        transaction
          .select({ jobId: transformationAttempts.jobId })
          .from(transformationAttempts)
          .where(eq(transformationAttempts.id, attemptId)),
      ),
    )
    .for("update");
  if (row?.status !== JobStatus.RUNNING) {
    throw new JobNotRunningError(
      `The job for attempt ${attemptId} is no longer running.`,
    );
  }
}

export async function markAttemptComplete(
  transaction: Transaction,
  attemptId: string,
  review: "accepted" | "pending" = "pending",
  moderation?: ShownModeration,
): Promise<void> {
  await lockRunningJob(transaction, attemptId);
  const completedAt = new Date();
  await transaction
    .update(transformationAttempts)
    .set({
      completedAt,
      ...(review === "pending" ? {} : { acceptedAt: completedAt }),
      ...moderationColumns(moderation),
    })
    .where(eq(transformationAttempts.id, attemptId));
}

/**
 * The head document, only while one completed but unaccepted attempt of this
 * adaptation still owns it. Used as an `exists` guard so a stale request cannot
 * accept, undo or overwrite a review that has already moved on.
 */
export function pendingAttemptOwnsHead(
  transaction: Transaction,
  input: { adaptationId: string; attemptId: string; resourceDocumentId: string },
) {
  return transaction
    .select({ id: resourceDocuments.id })
    .from(resourceDocuments)
    .innerJoin(
      transformationAttempts,
      eq(transformationAttempts.id, resourceDocuments.transformationAttemptId),
    )
    .innerJoin(
      transformations,
      eq(transformations.id, transformationAttempts.transformationId),
    )
    .where(
      and(
        eq(resourceDocuments.id, input.resourceDocumentId),
        eq(transformationAttempts.id, input.attemptId),
        eq(transformations.adaptationId, input.adaptationId),
        isNull(transformationAttempts.acceptedAt),
        isNotNull(transformationAttempts.completedAt),
      ),
    );
}

export type StoredSuggestion = typeof suggestedTransformations.$inferSelect;
export type StoredAttempt = typeof transformationAttempts.$inferSelect;
export type StoredTransformation = typeof transformations.$inferSelect;

export type ParsedStoredDocument = Omit<
  typeof resourceDocuments.$inferSelect,
  "document"
> &
  Readonly<{ document: ResourceDocument }>;

/**
 * Stored documents leave the repository only through here, so older schema
 * versions are upgraded in memory. Stored rows are not rewritten.
 */
export function parseStoredDocumentRow(
  row: typeof resourceDocuments.$inferSelect,
): ParsedStoredDocument {
  return { ...row, document: parseResourceDocument(row.document) };
}
