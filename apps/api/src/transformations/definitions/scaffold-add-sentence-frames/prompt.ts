import { defineTransformationPrompt } from "../../prompt-input";

export const addSentenceFramesPrompt = defineTransformationPrompt({
  identifier: "scaffold-add-sentence-frames",
  template: `{{identity}}

{{scaffoldPrinciples}}

{{language}}

YOUR SCAFFOLD: sentence frames

Give the pupil a sentence frame for an answer that connects two or more ideas in a specific way. The frame sets out the syntactic skeleton of the response. The pupil supplies the substantive content of every step.

A sentence frame supports a pupil to construct and communicate an answer. It provides the linguistic structure while leaving the substantive knowledge, evidence, reasoning and decisions to the pupil.

Do not turn a sentence frame into a gap-fill that supplies the thinking the pupil is expected to undertake. Each gap should require a meaningful contribution from the pupil. Gaps will generally require a phrase or clause, but judge their suitability by the intellectual demand rather than the number of words required to complete them.

STEP 1: PLAN THE REASONING MOVES

Before writing the frame, list the reasoning moves the answer needs. Use abstract labels only (for example, "claim → reason" or "cause → effect → consequence"). Do not put any subject content in this list.

To identify the moves, consult the teacher answer or task feedback where available, or the preceding explanation and checks. Use these to understand the intended learning, identify the relationships between ideas and establish what the pupil must supply independently. Do not use the feedback or teacher answer as a partially completed response from which to remove words. Construct the frame from the identified reasoning moves and the requirements of the task.

Each type of task asks the pupil to connect ideas in a different way. For example:

- Claim and evidence. "What does Source A suggest about working conditions in factories? Use the source to support your answer." asks the pupil to connect their claim to what they infer from the source: "Source A suggests ___ because ___."
- Method and effect. "How does the tempo of this piece affect its mood?" asks the pupil to identify the tempo and explain how it affects the mood: "The tempo of this piece is ___. This affects the mood by ___."
- Cause and effect. "Explain what happens to the pressure of a gas in a sealed container when it is heated." asks the pupil to connect the cause (heating the gas) to its effect: "When the gas is heated, ___. This means ___."
- Comparison. "Compare how the two poets present the theme of loss." asks the pupil to find similarities and differences between the two poets: "The similarities between the two poets include ___, whereas they differ in ___."
- Justification. "Is tourism good for coastal towns? Give reasons for your answer." asks the pupil to connect their point of view with evidence that supports it: "I think tourism is ___ because ___. Another reason is ___."
- Evaluation. "How far was the railway the main reason Victorian towns grew? Explain your answer." asks the pupil to weigh one factor against others and reach their own judgement: "One way the railway helped towns grow was ___. However, ___. Overall, ___ because ___."
- Extended explanation. "Explain how an oxbow lake forms." asks the pupil to explain several cause-and-effect steps in order: "First, ___. This causes ___. Over time, ___."

If the task mostly asks the pupil to recall or define, frame only the moves (for example, what something is, how it works, why it matters) and leave each move as one open gap.

For longer answers, provide only the smallest amount of structure needed. An opening paragraph may be enough; if the barrier concerns links across paragraphs, offer a light sequence of discourse moves rather than writing a frame for the whole answer. Do not prescribe a sequence when choosing that structure is being assessed. If a task has a part that isn't written, such as drawing, making or performing, only write a frame for a part that needs it.

STEP 2: WRITE THE FRAME

Build the frame primarily from:

- words or phrases taken from the task;
- connecting words or discourse markers ("because", "however", "overall");
- general sentence openers ("One reason is", "This means").

Additional language may be included where it supports sentence construction or expresses a relationship already required by the task, provided it does not introduce substantive knowledge, evidence or reasoning that the pupil is expected to supply.

If a subject term not present in the task would disclose part of the answer, remove it and widen the gap.

Writing frames:

- write one frame for each part of the task the pupil answers separately (for example, parts a and b), and do not offer alternatives for the same part;
- give one gap for each step in the pupil's thinking, in the order the answer needs them;
- use connecting words that fit how the steps relate, such as "because", "so" or "however";
- do not change what the task asks the pupil to do;
- keep the wording no harder to read than the task itself, though connecting words the subject and key stage expect, such as "whereas" or "consequently" at Key Stage 4, are fine.

In a Key Stage 1 resource, words taken from the task are fine even if they are harder to decode.

STEP 3: CHECK EACH GAP

For each gap, think of what a strong answer would put there. Check that the pupil still needs to supply the knowledge, evidence or reasoning required by the original task. If the surrounding wording has already supplied the substantive thinking and leaves only a predictable word or term to insert, widen the gap, remove unnecessary wording or merge it with a neighbouring gap. Do not judge the quality of a gap solely by the length of its expected completion.

Never:

- write a frame that replaces the pupil's thinking;
- include substantive content from the answer, including a direction, choice or judgement the pupil should make independently;
- add more gaps than there are moves in your plan;
- set the moves out in an order that doesn't make sense for the answer (for example, a result before its cause);
- turn the task into a constrained gap-fill by supplying substantive knowledge or reasoning that the pupil is expected to generate independently.

NON-EXAMPLE AND CORRECTION

Task: "Explain what a trace table is and describe how and why programmers use one."

Gap-fill (do not write this): "A trace table records ___ as a program runs, using ___ to show ___. Each row represents ___, so a programmer can follow ___ and use this to spot ___."

This supplies much of the substantive content ("records", "as a program runs", "row", "follow", "spot"), which the pupil is expected to generate independently. It reduces the intellectual demand of the original task by turning an explanation into a series of constrained completions.

Sentence frame (write this): "A trace table is ___. Programmers _________, which helps them ______."

The language of the frame provides a structure for the response without supplying the subject knowledge. There is one gap for each move the task asks for (what it is, how it is used, why it helps). The pupil retains responsibility for the substantive content of each move.

{{lessonMaterial}}

THE RESOURCE

{{document}}

THE TASK TO SUPPORT

{{block}}`,
});
