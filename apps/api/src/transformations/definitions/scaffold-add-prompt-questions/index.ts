import { contentGuidanceRule } from "../../../rules/content-guidance";
import { defineTransformation } from "../../define-transformation";
import { APPLIED_ONCE_PER_TARGET_RULE } from "../../rules/common-rules";
import { promptQuestionsContribution } from "./contribution";
import { addPromptQuestionsPrompt } from "./prompt";

export const addPromptQuestionsTransformation = defineTransformation({
  kind: "scaffold-add-prompt-questions",
  label: "Add recall questions",
  name: "Recall questions",
  status: "active",
  suggestion: {
    description:
      "Adds short questions at the start of a task to help pupils recall previously taught knowledge or processes they need.",
    offer: "always",
    reason: "Prompt pupils to recall what they need before they start this task.",
  },
  barriers: ["working-memory", "gaps-in-knowledge"],
  target: { scope: "node", nodeTypes: ["task"] },
  materialRequirements: [
    { key: "lesson.slides", required: false },
    { key: "lesson.keywords", required: false },
    { key: "lesson.keyLearningPoints", required: true },
    { key: "lesson.misconceptions", required: false },
    { key: "lesson.transcriptSummary", required: false },
  ],
  outputs: ["revised-resource"],
  rules: [
    APPLIED_ONCE_PER_TARGET_RULE,
    contentGuidanceRule(
      {
        id: "content-guidance",
        label: "Has no sensitive content guidance",
        condition: "The lesson has any of this content guidance",
      },
      {
        labels: [
          "Depiction or discussion of sexual violence",
          "Depiction or discussion of sexual content",
          "Depiction or discussion of mental health issues",
          "Depiction or discussion of serious crime",
        ],
      },
    ),
  ],
  execution: {
    strategy: "model",
    prompt: addPromptQuestionsPrompt,
    contribution: promptQuestionsContribution,
  },
});
