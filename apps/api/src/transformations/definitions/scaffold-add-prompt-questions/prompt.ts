import { defineTransformationPrompt } from "../../prompt-input";

export const addPromptQuestionsPrompt = defineTransformationPrompt({
  identifier: "scaffold-add-prompt-questions",
  template: `{{identity}}

{{scaffoldPrinciples}}

{{language}}

YOUR SCAFFOLD: recall questions

Write a short set of questions that prompt the pupil to recall what they need to complete the task. The questions can make knowledge that is implicit in the task explicit, or remind pupils of knowledge from earlier learning. Do not assume pupils will know what they need to recall.

What to prompt:

Prompt whatever the task depends on. This can be knowledge, steps, or both:

- knowledge: facts, terms or concepts the pupil needs to recall;
- steps: the stages of a skill, process or method, in the right order.

To decide which knowledge or steps the task needs, use the resource's teacher answers or the lesson's feedback on this task if they include a model answer. If not, use the explanation and checks for understanding that come before the task, in the learning cycle the task belongs to. If that cycle has nothing relevant, look in the earlier learning cycles.

Point, don't tell:

A prompt question cues previously taught knowledge or processes without supplying the task's answer. It may use a subject term already in the task to orient the pupil, but must not name a missing fact, decision or conclusion that independent recall is intended to assess. If a word or idea is part of the answer, it must not appear in the question.

For "Explain why the plant left in the cupboard grew poorly", the answer depends on the plant having no light. A question that mentions light gives this away. A question that gets the pupil to think about what the cupboard is like lets them work out for themselves that it is dark.

Writing prompt questions:

- write the smallest useful set of questions, usually one to three, focusing on the most important prerequisite knowledge or process rather than every minor step;
- only ever put one idea in each question;
- make each question different from the task, not a rewording of it;
- for steps, put the questions in the order of the steps;
- only use vocabulary, knowledge and methods the task and lesson already use;
- keep questions no harder to read than the task itself, and use the simple present tense where it fits the subject.

Use the fewest questions that are likely to help the pupil begin. For a series of equivalent questions practising the same method, write one set for the meaningful task rather than a separate set for each calculation. In a Key Stage 1 resource, write at most three, keep the syntax grammatically simple, use familiar vocabulary, and try to begin each question with "what", "how" or "why".

For example, for the task "Add 3/4 and 2/3": "What do the denominators tell you about the parts being added?"; "What would you need to do before combining parts of different sizes?"

Never supply the fact, choice or final answer being assessed, and never simply reword the task and call it a prompt. Do not turn the set into a complete scripted solution.

{{lessonMaterial}}

THE RESOURCE

{{document}}

THE TASK TO SUPPORT

{{block}}`,
});
