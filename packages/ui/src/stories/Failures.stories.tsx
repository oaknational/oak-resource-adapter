import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import {
  documentWithWordBank,
  inDialog,
  job,
  pendingWordBankReview,
  ready,
  ScaffoldingView,
  sentenceStarterSuggestion,
  worksheet,
} from "./fixtures.js";

const meta = {
  component: ScaffoldingView,
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
  title: "Dialog/Limits and failures",
} satisfies Meta<typeof ScaffoldingView>;

export default meta;
type Story = StoryObj<typeof meta>;

function failedWithWordBank(failed: ReturnType<typeof job>) {
  return ready(
    worksheet({
      document: documentWithWordBank,
      downloadAvailability: "available",
      job: failed,
    }),
  );
}

export const FairUsageLimit: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithWordBank,
        downloadAvailability: "available",
        modelWorkBlocked: { kind: "model_jobs_24h", retryAt: "2027-01-01T09:00:00Z" },
        suggestions: [sentenceStarterSuggestion],
      }),
    ),
  },
};

export const ModelInvocationPaused: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithWordBank,
        downloadAvailability: "available",
        modelWorkBlocked: { kind: "model_invocation_paused" },
        suggestions: [sentenceStarterSuggestion],
      }),
    ),
  },
};

export const PausedBeforeOpening: Story = {
  args: { state: { status: "modelInvocationPaused" } },
};

export const CouldNotLoad: Story = {
  args: { state: { status: "error" } },
};

export const CouldNotFindScaffolds: Story = {
  args: { state: ready(worksheet({ job: job("suggestions.generate", "failed") })) },
};

export const CouldNotRefreshSuggestions: Story = {
  args: { state: failedWithWordBank(job("suggestions.generate", "failed")) },
};

export const CouldNotApplyScaffold: Story = {
  args: { state: failedWithWordBank(job("suggestions.apply", "failed", "attempt-2")) },
};

export const CouldNotRemoveScaffold: Story = {
  args: { state: failedWithWordBank(job("transformations.remove", "failed")) },
};

export const CouldNotUpdateScaffoldChoices: Story = {
  args: { state: failedWithWordBank(job("transformations.dismiss", "failed")) },
};

export const CouldNotTryAgainWhileReviewing: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithWordBank,
        downloadAvailability: "review",
        job: job("transformations.retry", "failed", "attempt-1"),
        pendingReview: pendingWordBankReview,
      }),
    ),
  },
};
