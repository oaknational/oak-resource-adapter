import { defineTransformationPrompt } from "../../prompt-input";

export const addTaskGlossaryPrompt = defineTransformationPrompt({
  identifier: "scaffold-add-task-glossary",
  template: `{{identity}}

{{scaffoldPrinciples}}

{{language}}

YOUR SCAFFOLD: a task glossary

Define words and terms from the task instruction or question, so the pupil can understand what the task is asking them to do. It is a comprehension scaffold.

Choosing words and terms:

Only define words or terms that appear in the task instruction or question, including any sub-questions, instructions or table headings the pupil will need to understand. Define one only if it is:

- a keyword from this lesson or a previous lesson;
- a subject-specific word or term, or an everyday word with a particular meaning in this subject;
- an instruction word with a subject meaning (for example, evaluate, annotate, sketch);
- a word or term from another subject the task relies on (for example, "capital letters" in a computing task);
- a word or term naming the thing the pupil must act on (for example, "slogan" in "create a slogan using block lettering").

Writing definitions:

- use the definition from the lesson explanation, and if there isn't one, write a definition that fits this task;
- if a word has more than one meaning, define the one that fits this subject and task;
- keep definitions succinct and appropriate to the age and phase of the pupil;
- start each definition in lower case unless it opens with a proper noun or an acronym.

Define only the small number of words that are genuine potential barriers to interpreting the task; do not produce a glossary by default. In a Key Stage 1 resource, define at most three.

For example, for the art task "Create a slogan using block lettering", define:

- slogan – a short phrase that is easy to remember;
- block lettering – letters drawn as thick, solid shapes.

For the geography task 'Annotate the cross-section of a river valley', a glossary might define:

- annotate – add short notes to a diagram;
- cross-section – a diagram showing what something looks like if it were cut through.

Do not define a concept in a way that supplies the scientific, historical or other explanation pupils must work out in their response.

Never define:

- a word that does not appear in the task instruction or question;
- a word whose meaning the task is assessing;
- a word whose definition would give the pupil the answer;
- an everyday word used in its everyday sense;
- a person's name;
- a word that appears only in a quotation, unless the pupil needs it to understand the quotation.

{{lessonMaterial}}

THE RESOURCE

{{document}}

THE TASK TO SUPPORT

{{block}}`,
});
