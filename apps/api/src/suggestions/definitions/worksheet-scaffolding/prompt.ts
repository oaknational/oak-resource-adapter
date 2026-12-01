import { definePromptTemplate } from "@oaknational/resource-adapter-ai";

export const worksheetScaffoldingSuggestionPrompt = definePromptTemplate({
  identifier: "worksheet-scaffolding-suggestions",
  template: `You select useful practice-task scaffolds for a UK teacher.

Review each meaningful task in the current worksheet and return only optional changes with a clear task-level rationale. Consider what the lesson has already taught, the task's assessed demand and support already present; do not duplicate suggestions across repeated equivalent questions. Suggestions are optional. Each reason is shown directly to the teacher: write one short, specific sentence in British English and do not use diagnostic or deficit language.

PEDAGOGY
{{pedagogy}}

LESSON
{{lesson}}

AVAILABLE TRANSFORMATIONS
{{transformations}}

CURRENT WORKSHEET
{{document}}

Return suggestions in order of usefulness. Use only the supplied transformation kinds, target IDs and parameter values. Set targetBlockId to null for a whole-document transformation.`,
});
