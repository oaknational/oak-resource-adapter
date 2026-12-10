import { z } from "zod";

import type { InlineContent, ResourceNode } from "@oaknational/resource-document";

import {
  contributionExtensions,
  definePreparedContribution,
  helpLead,
} from "../../contributions/contribution";
import { insertAfterIntroduction } from "../../contributions/place";
import type {
  ContributionContext,
  TransformationContribution,
} from "../../contributions/contribution";

const LEAD = helpLead("Try using these hints:");

const promptQuestionsSchema = z.strictObject({
  questions: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(10)
    .describe("Pupil-facing recall questions supporting this task, in use order."),
});

function text(value: string): InlineContent {
  return [{ type: "text", text: value }];
}

function promptQuestions(
  context: ContributionContext,
  questions: readonly string[],
): ResourceNode {
  const extensions = contributionExtensions(context);

  return {
    id: `${context.contributionId}-prompt-questions`,
    type: "section",
    extensions,
    children: [
      {
        id: `${context.contributionId}-prompt-questions-lead`,
        type: "paragraph",
        layout: { keepWithNext: true },
        content: LEAD,
        extensions,
      },
      ...questions.map((question, index) => {
        const number = index + 1;

        return {
          id: `${context.contributionId}-prompt-question-${number}`,
          type: "paragraph" as const,
          content: text(`${number}. ${question}`),
          extensions,
        };
      }),
    ],
  };
}

export const promptQuestionsContribution: TransformationContribution = {
  prepare: (context) => {
    const task = context.targetNode;
    if (task === undefined) {
      throw new Error(`${context.transformationKind} needs the task it supports.`);
    }

    return definePreparedContribution({
      name: "prompt_questions",
      schema: promptQuestionsSchema,
      apply: (output) => [
        insertAfterIntroduction(
          context.document,
          promptQuestions(context, output.questions),
          task.id,
        ),
      ],
    });
  },
};
