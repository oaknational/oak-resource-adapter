import type { RegisteredTransformationKind } from "../../transformations/registry";

export const NODE_SCAFFOLDS = {
  frames: "scaffold-add-sentence-frames",
  starters: "scaffold-add-sentence-starters",
  taskGlossary: "scaffold-add-task-glossary",
  wordBank: "scaffold-add-word-bank",
} as const satisfies Record<string, RegisteredTransformationKind>;

export type NodeScaffold = keyof typeof NODE_SCAFFOLDS;

export type WorksheetExpectation = Readonly<{
  lessonSlug: string;
  /** Every question node in the fixture; an empty list expects no node scaffold. */
  questions: Readonly<Record<string, readonly NodeScaffold[]>>;
}>;

/**
 * The human decisions from the suggestion-agent review sheet. A task with no
 * question node in the fixture (air resistance task A) cannot be targeted.
 */
export const worksheetScaffoldingExpectations: readonly WorksheetExpectation[] = [
  {
    lessonSlug: "adopting-different-perspectives",
    questions: {
      "question-1": ["taskGlossary", "starters"],
      "question-2": ["taskGlossary", "starters"],
    },
  },
  {
    lessonSlug:
      "explain-how-the-quotient-is-affected-when-the-divisor-is-equal-to-the-dividend",
    questions: {
      "question-1": [],
      "question-2": [],
      "question-3": [],
      "question-4": [],
      "question-5": [],
      "question-6": [],
    },
  },
  {
    lessonSlug: "forming-ions-for-ionic-bonding",
    questions: {
      "question-1": ["taskGlossary"],
      "question-2": ["wordBank", "starters"],
      "question-3": ["wordBank"],
    },
  },
  {
    lessonSlug: "using-trace-tables",
    questions: {
      "question-1": ["wordBank", "frames"],
      "question-2": ["wordBank"],
    },
  },
  {
    lessonSlug: "air-resistance-do-and-review",
    questions: {
      "question-1": ["wordBank", "frames"],
    },
  },
  {
    lessonSlug: "the-river-nile",
    questions: {
      "question-1": [],
      "question-2": ["wordBank", "starters"],
      "question-3": ["wordBank", "starters"],
    },
  },
  {
    lessonSlug: "what-greek-myths-can-tell-us-about-ancient-greece",
    questions: {
      "question-1": [],
      "question-2": ["wordBank", "taskGlossary", "starters"],
    },
  },
  {
    lessonSlug: "what-we-know-about-ancient-greece",
    questions: {
      "question-1": ["wordBank"],
      "question-2": ["wordBank", "taskGlossary", "starters"],
    },
  },
  {
    lessonSlug: "subordination-with-because",
    questions: {
      "question-1": ["taskGlossary"],
      "question-2": [],
    },
  },
  {
    lessonSlug: "analysing-in-flanders-fields",
    questions: {
      "question-1": ["taskGlossary", "starters"],
      "question-2": ["taskGlossary", "starters"],
      "question-3": ["taskGlossary"],
    },
  },
  {
    lessonSlug: "checking-and-securing-understanding-of-multiplication-and-division",
    questions: {
      "question-1": [],
      "question-2": [],
      "question-3": [],
      "question-4": ["starters"],
      "question-5": ["starters"],
    },
  },
  {
    lessonSlug: "formation-of-fossil-fuels",
    questions: {
      "question-1": ["taskGlossary"],
      "question-2": [],
    },
  },
  {
    lessonSlug: "what-is-the-rule-of-law-and-how-does-it-support-a-fair-society",
    questions: {
      "question-1": ["starters"],
      "question-2": ["wordBank", "starters"],
      "question-3": ["frames"],
    },
  },
  {
    lessonSlug: "calculating-specific-heat-capacity-e-equals-m-c",
    questions: {
      "question-1": ["wordBank", "starters"],
      "question-2": [],
      "question-3": [],
      "question-4": [],
      "question-5": [],
      "question-6": ["taskGlossary"],
    },
  },
  {
    lessonSlug: "design-specification",
    questions: {
      "question-1": ["taskGlossary"],
      "question-2": ["taskGlossary"],
      "question-3": ["taskGlossary", "frames"],
    },
  },
];
