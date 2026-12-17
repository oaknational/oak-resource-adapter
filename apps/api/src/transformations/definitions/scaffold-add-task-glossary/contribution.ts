import {
  definePreparedContribution,
  helpLead,
  type TransformationContribution,
} from "../../contributions/contribution";
import {
  applyDefinitionList,
  definedTermsSchema,
} from "../../contributions/definition-list";

const LEAD = helpLead("Try using these definitions to understand the task:");

export const taskGlossaryContribution: TransformationContribution = {
  prepare: (context) =>
    definePreparedContribution({
      name: "task_glossary",
      schema: definedTermsSchema,
      apply: (output) => applyDefinitionList(context, LEAD, output.entries),
    }),
};
