import { defineTransformation } from "../../define-transformation";
import { APPLIED_ONCE_PER_TARGET_RULE } from "../../rules/common-rules";
import { sentenceFramesContribution } from "./contribution";
import { addSentenceFramesPrompt } from "./prompt";

export const addSentenceFramesTransformation = defineTransformation({
  kind: "scaffold-add-sentence-frames",
  label: "Add sentence frames",
  status: "active",
  suggestion: {
    description:
      "Gives a pupil the shape of a response that has several moves, which they then complete.",
    useWhen:
      "The pupil must answer in written or spoken sentences, needs support organising several connected ideas into a response, and the independent selection of that structure is not itself the main thing being assessed.",
    avoidWhen:
      "The response is a word, number, label or selection, or is not given in words; the task already includes equivalent structural support; or independently constructing the order and relationships of ideas is what the task assesses. Avoid a conventional analytical frame for an open-ended creative task when it would constrain voice or originality. Do not decide starter versus frame simply by the number of questions or paragraphs: judge the relationships the pupil must express and the support that can safely be provided.",
  },
  barriers: ["working-memory", "processing"],
  excludes: ["scaffold-add-sentence-starters"],
  target: { scope: "node", nodeTypes: ["question"] },
  materialRequirements: [
    { key: "lesson.slides", required: false },
    { key: "lesson.keyLearningPoints", required: false },
    { key: "lesson.keywords", required: false },
    { key: "lesson.transcriptSummary", required: false },
  ],
  outputs: ["revised-resource"],
  rules: [APPLIED_ONCE_PER_TARGET_RULE],
  execution: {
    strategy: "model",
    prompt: addSentenceFramesPrompt,
    contribution: sentenceFramesContribution,
  },
});
