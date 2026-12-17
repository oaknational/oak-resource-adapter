import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";

import {
  documentWithWordBank,
  inDialog,
  job,
  openMenu,
  pendingWordBankReview,
  ready,
  scaffoldAdded,
  ScaffoldingView,
  sentenceStarterSuggestion,
  wordBankSuggestion,
  worksheet,
} from "./fixtures.js";

const meta = {
  component: ScaffoldingView,
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
  title: "Dialog/Scaffolding",
} satisfies Meta<typeof ScaffoldingView>;

export default meta;
type Story = StoryObj<typeof meta>;

const withSuggestions = worksheet({
  suggestions: [wordBankSuggestion, sentenceStarterSuggestion],
});

const reviewing = worksheet({
  document: documentWithWordBank,
  downloadAvailability: "review",
  pendingReview: pendingWordBankReview,
  suggestions: [sentenceStarterSuggestion],
});

export const Suggestions: Story = {
  args: { state: ready(withSuggestions) },
};

/** No transformation offers more than one support level yet; the view supports it. */
export const SeveralSupportLevels: Story = {
  args: {
    state: ready(
      worksheet({
        suggestions: [
          {
            ...wordBankSuggestion,
            inputs: [
              {
                ...wordBankSuggestion.inputs[0],
                options: [
                  ...wordBankSuggestion.inputs[0].options,
                  {
                    description: "Lists the words with a short definition of each.",
                    label: "Add a word bank with definitions",
                    value: "mid",
                  },
                ],
              },
            ],
          },
        ],
      }),
    ),
  },
};

export const ApplyingScaffold: Story = {
  args: {
    state: ready(
      worksheet({
        job: job("suggestions.apply", "running"),
        suggestions: [sentenceStarterSuggestion],
      }),
      {
        applyingSuggestion: {
          id: wordBankSuggestion.id,
          listedSuggestions: withSuggestions.suggestions,
          targetBlockId: wordBankSuggestion.targetBlockId,
        },
      },
    ),
  },
};

export const RefreshingSuggestions: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithWordBank,
        downloadAvailability: "available",
        job: job("suggestions.generate", "running"),
      }),
    ),
  },
};

export const Reviewing: Story = {
  args: { state: ready(reviewing) },
};

export const ReviewingWithReasonShown: Story = {
  args: { state: ready(reviewing) },
  play: async ({ canvasElement, userEvent }) => {
    const disclosure = within(canvasElement.ownerDocument.body).getByRole("button", {
      name: "How this can support your pupils",
    });
    await userEvent.click(disclosure);
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  },
};

export const ReviewingWithContentGuidance: Story = {
  args: {
    state: ready({
      ...reviewing,
      pendingReview: {
        ...pendingWordBankReview,
        contentGuidance: [
          { category: "language", label: "Language" },
          { category: "upsetting", label: "Upsetting or sensitive content" },
        ],
      },
    }),
  },
};

export const TryingScaffoldAgain: Story = {
  args: {
    state: ready({ ...reviewing, job: job("transformations.retry", "running") }),
  },
};

export const ScaffoldAdded: Story = {
  args: { state: scaffoldAdded },
};

export const RemovingScaffold: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithWordBank,
        downloadAvailability: "busy",
        job: job("transformations.remove", "running"),
      }),
      { actionIsPending: true },
    ),
  },
};

export const WithheldScaffold: Story = {
  args: {
    state: ready(
      worksheet({
        suggestions: [sentenceStarterSuggestion],
        withheld: {
          attemptId: "attempt-withheld",
          kind: "scaffold-add-sentence-starters",
          moderationCategories: ["u/sensitive-content"],
          safetyResult: "highly-sensitive",
          targetBlockId: "question-1",
        },
      }),
    ),
  },
};

export const WithheldAsToxic: Story = {
  args: {
    state: ready(
      worksheet({
        withheld: {
          attemptId: "attempt-withheld",
          kind: "scaffold-add-word-bank",
          moderationCategories: ["t/encourages-harmful-behaviour"],
          safetyResult: "toxic",
          targetBlockId: null,
        },
      }),
    ),
  },
};

export const WithheldKeepingEarlierVersion: Story = {
  args: {
    state: ready({
      ...reviewing,
      withheld: {
        attemptId: "attempt-withheld",
        kind: "scaffold-add-word-bank",
        moderationCategories: ["u/sensitive-content"],
        safetyResult: "highly-sensitive",
        targetBlockId: "question-1",
      },
    }),
  },
};

export const NoScaffoldsFound: Story = {
  args: { state: ready(worksheet()) },
};

const openMoreOptions = openMenu("More options");

export const MoreOptions: Story = {
  args: { state: scaffoldAdded },
  play: openMoreOptions,
};

export const StartAgainConfirmation: Story = {
  args: { state: scaffoldAdded },
  play: async (context) => {
    await openMoreOptions(context);
    const page = within(context.canvasElement.ownerDocument.body);
    await context.userEvent.click(page.getByRole("menuitem", { name: /^Start again/ }));
    await page.findByRole("button", { name: "Yes, start again" });
  },
};

export const ResumeChoice: Story = {
  args: {
    state: {
      accessTier: "full",
      resumable: {
        adaptationId: "adaptation-1",
        pendingScaffoldCount: 1,
        scaffoldCount: 2,
        updatedAt: "2026-12-01T10:00:00Z",
      },
      status: "choosing",
    },
  },
};

export const NeedsSetup: Story = {
  args: { state: { status: "needsSetup" } },
};
