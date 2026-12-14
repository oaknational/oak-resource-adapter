import {
  definePreparedContribution,
  helpLead,
  type TransformationContribution,
} from "../../contributions/contribution";
import { applyLineList, lineListSchemaOf } from "../../contributions/line-list";

const LEAD = helpLead("Try building your answer with:");

export const sentenceFramesContribution: TransformationContribution = {
  prepare: (context) =>
    definePreparedContribution({
      name: "sentence_frames",
      schema: lineListSchemaOf(6),
      apply: (output) => applyLineList(context, LEAD, output.lines),
    }),
};
