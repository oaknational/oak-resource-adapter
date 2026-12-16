import { createHash } from "node:crypto";

import { capabilityDefinitions } from "../capabilities/registry";
import type { JobJsonValue } from "../jobs/domain";

export const CAPABILITY = capabilityDefinitions.worksheetScaffolding;
export const SUGGESTION_FLOW_ID = CAPABILITY.suggestionFlowId;

/** Initial generation and teacher-requested regeneration share one operation. */
export const SUGGESTION_OPERATION_KIND = `suggestions.${SUGGESTION_FLOW_ID}`;
export const REMOVAL_OPERATION_KIND = "transformations.remove";
export const DISMISSAL_OPERATION_KIND = "transformations.dismiss";

/**
 * Identifies reviewing one worksheet for suggestions. The automatic run shares this
 * key with the operation it records, so concurrent readers ask for the same review.
 */
export function suggestionOperationKey(resourceDocumentId: string): string {
  return `suggest:${resourceDocumentId}`;
}

export function suggestionRetryJobKey(
  resourceDocumentId: string,
  requestId: string,
): string {
  return `retrySuggestions:${resourceDocumentId}:${requestId}`;
}

/**
 * Undoing reopens the same offer, so keying on the offer alone would make a second
 * acceptance replay the first job and silently do nothing.
 */
export function applicationJobKey(
  suggestion: { id: string; undoCount: number },
  params: Readonly<Record<string, JobJsonValue>>,
  requestId: string,
): string {
  const paramsHash = createHash("sha256")
    .update(JSON.stringify(params))
    .digest("base64url")
    .slice(0, 16);
  return `apply:${suggestion.id}:${suggestion.undoCount}:${paramsHash}:${requestId}`;
}

export function transformationRetryJobKey(
  attemptId: string,
  requestId: string,
): string {
  return `retry:${attemptId}:${requestId}`;
}

export function removalJobKey(
  resourceDocumentId: string,
  contributionId: string,
  requestId: string,
): string {
  return `remove:${resourceDocumentId}:${contributionId}:${requestId}`;
}

/**
 * Leaves out the target block: a generated block ID can be long enough to push the
 * key past its 128-character limit, and the request ID already identifies the click.
 */
export function dismissalJobKey(resourceDocumentId: string, requestId: string): string {
  return `dismiss:${resourceDocumentId}:${requestId}`;
}

/** Coordinates work that reads or replaces one version of an adaptation head. */
export function adaptationHeadConcurrencyKey(
  adaptationId: string,
  resourceDocumentId: string,
): string {
  return `adaptation:${adaptationId}:head:${resourceDocumentId}`;
}
