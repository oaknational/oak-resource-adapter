import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { ResourceAdapterApiError } from "../errors.js";
import { DownloadFeedback, inDialog, openMenu } from "./fixtures.js";

const meta = {
  args: { state: { phase: "preparing" } },
  component: DownloadFeedback,
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
  title: "Dialog/Download feedback",
} satisfies Meta<typeof DownloadFeedback>;

export default meta;
type Story = StoryObj<typeof meta>;

const failed = new ResourceAdapterApiError("Request failed", 500);

export const PreparingScaffolded: Story = {};

export const PreparingOriginal: Story = { args: { lastVariant: "original" } };

export const Downloading: Story = { args: { state: { phase: "downloading" } } };

export const RefreshingWorksheet: Story = { args: { state: { phase: "refreshing" } } };

export const Downloaded: Story = { args: { state: { phase: "done" } } };

export const CouldNotPrepare: Story = {
  args: { state: { error: failed, phase: "error", stage: "preparation" } },
};

export const CouldNotDownload: Story = {
  args: { state: { error: failed, phase: "error", stage: "delivery" } },
};

export const CouldNotRefresh: Story = {
  args: { state: { error: failed, phase: "error", stage: "refresh" } },
};

export const SignInAgain: Story = {
  args: {
    state: {
      error: new ResourceAdapterApiError("Unauthorised", 401),
      phase: "error",
      stage: "preparation",
    },
  },
};

/** The too-large file stays disabled in the menu. */
export const TooLarge: Story = {
  args: {
    state: { error: failed, phase: "tooLarge", stage: "preparation" },
    tooLargeKeys: new Set(["scaffolded.docx"]),
  },
  play: openMenu("Download worksheet"),
};
