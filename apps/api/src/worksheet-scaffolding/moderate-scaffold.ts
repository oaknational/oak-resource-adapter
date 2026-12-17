import {
  isWithheldSafetyResult,
  safetyResultOf,
  type ModerationFailureReason,
} from "@oaknational/resource-adapter-moderation";
import {
  contributedNodes,
  resourceNodesToPlainText,
  type ResourceDocument,
} from "@oaknational/resource-document";

import { JobInvariantError } from "../jobs/domain";
import type {
  ScaffoldModerator,
  ScaffoldSubject,
} from "../moderation/deterministic-moderator";
import type { ShownModeration, WithheldModeration } from "./repository";

export class ScaffoldModerationError extends Error {
  readonly reason: ModerationFailureReason;

  constructor(reason: ModerationFailureReason) {
    super(`Moderating the generated scaffold failed: ${reason}.`);
    this.reason = reason;
  }
}

export type ScaffoldModeration =
  | Readonly<{ shown: true; moderation: ShownModeration }>
  | Readonly<{ shown: false; moderation: WithheldModeration }>;

/**
 * Moderates only what this contribution added, so the rest of the worksheet
 * cannot hide or cause a flag. The content and the service's reply never reach
 * a log or an error message.
 */
export async function moderateScaffold(
  moderator: ScaffoldModerator,
  input: Readonly<{
    adaptationId: string;
    attemptId: string;
    contributionId: string;
    document: ResourceDocument;
    subject: ScaffoldSubject;
  }>,
): Promise<ScaffoldModeration> {
  const content = resourceNodesToPlainText(
    contributedNodes(input.document, input.contributionId),
    input.document.assets,
  );
  if (content === "") {
    throw new JobInvariantError("The generated scaffold has no text to moderate.");
  }

  const outcome = await moderator.moderate({
    content,
    context: { sessionId: input.adaptationId, messageId: input.attemptId },
    subject: input.subject,
  });
  if (outcome.outcome === "FAILED") {
    throw new ScaffoldModerationError(outcome.reason);
  }

  const result = safetyResultOf(outcome);
  const categories =
    outcome.outcome === "PASSED"
      ? []
      : [...outcome.flaggedCategories, ...outcome.unrecognisedCategories];
  return isWithheldSafetyResult(result)
    ? { shown: false, moderation: { result, categories } }
    : { shown: true, moderation: { result, categories } };
}
