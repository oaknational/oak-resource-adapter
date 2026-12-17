import type { Decorator, Meta } from "@storybook/nextjs-vite";
import type { ResourceDocument, ResourceNode } from "@oaknational/resource-document";
import type { WorksheetScaffoldingState } from "@oaknational/resource-adapter-contracts/internal";
import { fn, within } from "storybook/test";

import { ResourceAdapterDialogFrame } from "../ResourceAdapterDialog.js";
import type { LessonContext } from "../publicTypes.js";
import {
  WorksheetScaffoldingView,
  type WorksheetScaffolding,
} from "../capabilities/worksheet-scaffolding/WorksheetScaffoldingWorkflow.js";
import {
  WorksheetDownload,
  WorksheetDownloadState,
} from "../capabilities/worksheet-scaffolding/WorksheetDownload.js";
import type {
  ReadyWorkflow,
  WorkflowState,
} from "../capabilities/worksheet-scaffolding/workflowState.js";
import type { ResourceDownloadState } from "../useResourceDownload.js";

export const lesson: LessonContext = {
  availableResources: ["worksheet"],
  keyStageSlug: "ks2",
  lessonSlug: "adding-fractions",
  programmeSlug: "maths-primary-ks2",
  subjectSlug: "maths",
  title: "Adding fractions",
  yearGroupSlug: "year-6",
};

export const inDialog: Decorator = (Story) => (
  <ResourceAdapterDialogFrame capabilityId="worksheetScaffolding" isOpen onClose={fn()}>
    <Story />
  </ResourceAdapterDialogFrame>
);

function question(id: string, label: string, text: string): ResourceNode {
  return {
    children: [
      { content: [{ text, type: "text" }], id: `${id}-text`, type: "paragraph" },
    ],
    id,
    label,
    type: "question",
  };
}

const originalContent: ResourceNode[] = [
  {
    content: [{ text: "Adding fractions", type: "text" }],
    id: "title",
    level: 1,
    type: "heading",
  },
  {
    content: [{ text: "Show your working for each question.", type: "text" }],
    id: "instructions",
    type: "paragraph",
  },
  question("question-1", "1", "What is one half plus one quarter?"),
  question(
    "question-2",
    "2",
    "Explain why you need a common denominator to add fractions.",
  ),
];

export const originalDocument: ResourceDocument = {
  answers: [],
  assets: [],
  content: originalContent,
  diagnostics: [],
  id: "oak:worksheet:adding-fractions:pupil",
  language: "en-GB",
  metadata: { title: "Adding fractions worksheet" },
  profile: "worksheet.v0",
  provenance: {
    producer: { name: "storybook", version: "1" },
    source: { id: "adding-fractions", system: "oak" },
  },
  schemaVersion: "0.1",
};

export const documentWithWordBank: ResourceDocument = {
  ...originalDocument,
  content: originalDocument.content.map((node) =>
    node.id === "question-1" && node.type === "question"
      ? {
          ...node,
          children: [
            ...node.children,
            {
              entries: [
                { term: [{ text: "denominator", type: "text" }] },
                { term: [{ text: "numerator", type: "text" }] },
              ],
              extensions: { "oak:contribution": "contribution-1" },
              id: "word-bank-1",
              lead: [
                { strong: true, text: "Need help?", type: "text" },
                { text: " Try using these words:", type: "text" },
              ],
              type: "definitionList",
            },
          ],
        }
      : node,
  ),
};

export const documentWithTwoScaffolds: ResourceDocument = {
  ...documentWithWordBank,
  content: documentWithWordBank.content.map((node) =>
    node.id === "question-2" && node.type === "question"
      ? {
          ...node,
          children: [
            ...node.children,
            {
              content: [
                { text: "You need a common denominator because…", type: "text" },
              ],
              extensions: { "oak:contribution": "contribution-2" },
              id: "sentence-starter-2",
              type: "paragraph",
            },
          ],
        }
      : node,
  ),
};

type Suggestion = WorksheetScaffoldingState["suggestions"][number];
type Job = NonNullable<WorksheetScaffoldingState["job"]>;

export const wordBankSuggestion = {
  id: "suggestion-word-bank",
  inputs: [
    {
      id: "supportLevel",
      kind: "choice",
      label: "Support level",
      options: [
        {
          description: "Lists the words a pupil needs, without definitions.",
          label: "Add a word bank",
          value: "low",
        },
      ],
    },
  ],
  kind: "scaffold-add-word-bank",
  label: "Add a word bank",
  params: { supportLevel: "low" },
  reason: "This question depends on recalling several topic words.",
  targetBlockId: "question-1",
} as const satisfies Suggestion;

export const sentenceStarterSuggestion = {
  id: "suggestion-sentence-starter",
  kind: "scaffold-add-sentence-starters",
  label: "Add sentence starters",
  params: {},
  reason: "An explanation question is easier to begin with a prompt.",
  targetBlockId: "question-2",
} as const satisfies Suggestion;

export const pendingWordBankReview = {
  attemptId: "attempt-1",
  contentGuidance: [],
  contributionId: "contribution-1",
  kind: "scaffold-add-word-bank",
  label: "Add a word bank",
  reason: "This question depends on recalling several topic words.",
  supportLevel: "low",
  targetBlockId: "question-1",
} as const satisfies NonNullable<WorksheetScaffoldingState["pendingReview"]>;

export const pendingSentenceStarterReview = {
  attemptId: "attempt-2",
  contentGuidance: [],
  contributionId: "contribution-2",
  kind: "scaffold-add-sentence-starters",
  label: "Add sentence starters",
  reason: "An explanation question is easier to begin with a prompt.",
  supportLevel: null,
  targetBlockId: "question-2",
} as const satisfies NonNullable<WorksheetScaffoldingState["pendingReview"]>;

export function job(kind: Job["kind"], status: Job["status"], attemptId?: string): Job {
  return {
    ...(attemptId === undefined ? {} : { attemptId }),
    failureMessage: null,
    id: `job-${kind}`,
    kind,
    status,
  };
}

export function worksheet(
  overrides: Partial<WorksheetScaffoldingState> = {},
): WorksheetScaffoldingState {
  return {
    adaptationId: "adaptation-1",
    document: originalDocument,
    downloadAvailability: "original",
    job: job("suggestions.generate", "succeeded"),
    modelWorkBlocked: null,
    pendingReview: null,
    resourceDocumentId: "11111111-1111-4111-8111-111111111111",
    scaffoldNames: {
      "contribution-1": "Vocabulary bank",
      "contribution-2": "Sentence starters",
    },
    suggestions: [],
    withheld: null,
    ...overrides,
  };
}

export function ready(
  value: WorksheetScaffoldingState,
  overrides: Partial<Omit<ReadyWorkflow, "status" | "value">> = {},
): ReadyWorkflow {
  return {
    actionIsPending: false,
    applyingSuggestion: null,
    preparingFirstSuggestions: false,
    refreshedResourceDocumentId: null,
    status: "ready",
    value,
    ...overrides,
  };
}

function controls(state: WorkflowState): WorksheetScaffolding {
  return {
    acceptReview: fn(),
    applySuggestion: fn(),
    confirmSpend: fn(),
    dismissTarget: fn(),
    refresh: fn(async () => {}),
    removeContribution: fn(),
    resume: fn(),
    retryAttempt: fn(),
    retrySuggestions: fn(),
    retryTransformationReview: fn(),
    startFresh: fn(),
    state,
    tryAgain: fn(),
    undoReview: fn(),
  };
}

export function ScaffoldingView({ state }: Readonly<{ state: WorkflowState }>) {
  return (
    <WorksheetScaffoldingView
      apiBaseUrl="https://resource-adapter-api.example"
      capabilityLabel="Scaffold practice tasks"
      getToken={async () => null}
      isOpen
      lesson={lesson}
      onClose={fn()}
      onFinishSetup={fn()}
      onTermsRequired={fn()}
      track={fn()}
      workflow={controls(state)}
    />
  );
}

export const scaffoldAdded = ready(
  worksheet({
    document: documentWithWordBank,
    downloadAvailability: "available",
    suggestions: [sentenceStarterSuggestion],
  }),
);

/** Opens a dropdown and waits for its menu, so axe checks the open state. */
export function openMenu(name: string): NonNullable<Meta["play"]> {
  return async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(page.getByRole("button", { name }));
    await page.findByRole("menu", { name });
  };
}

export function DownloadFeedback({
  lastVariant = "scaffolded",
  state,
  tooLargeKeys = new Set(),
}: Readonly<{
  lastVariant?: "original" | "scaffolded";
  state: ResourceDownloadState;
  tooLargeKeys?: ReadonlySet<string>;
}>) {
  return (
    <WorksheetDownloadState
      availability="available"
      lastVariant={lastVariant}
      onSelect={fn()}
      state={state}
      tooLargeKeys={tooLargeKeys}
      worksheetWasRefreshed={false}
    >
      <WorksheetDownload />
    </WorksheetDownloadState>
  );
}
