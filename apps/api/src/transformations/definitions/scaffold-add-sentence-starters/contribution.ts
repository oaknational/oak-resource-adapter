import {
  definePreparedContribution,
  helpLead,
  type TransformationContribution,
} from "../../contributions/contribution";
import { applyLineList, lineListSchemaOf } from "../../contributions/line-list";

const LEAD = helpLead("Try starting with:");

export const sentenceStartersContribution: TransformationContribution = {
  prepare: (context) =>
    definePreparedContribution({
      name: "sentence_starters",
      schema: lineListSchemaOf(6),
      apply: (output) => applyLineList(context, LEAD, output.lines),
    }),
};
