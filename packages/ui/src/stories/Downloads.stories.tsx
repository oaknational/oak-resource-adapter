import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import {
  documentWithTwoScaffolds,
  documentWithWordBank,
  inDialog,
  job,
  openMenu,
  pendingSentenceStarterReview,
  ready,
  scaffoldAdded,
  ScaffoldingView,
  worksheet,
} from "./fixtures.js";

const openDownloadMenu = openMenu("Download worksheet");

const meta = {
  args: { state: scaffoldAdded },
  component: ScaffoldingView,
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
  title: "Dialog/Download menu",
} satisfies Meta<typeof ScaffoldingView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Available: Story = { play: openDownloadMenu };

export const LockedForReview: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithTwoScaffolds,
        downloadAvailability: "review",
        pendingReview: pendingSentenceStarterReview,
      }),
    ),
  },
  play: openDownloadMenu,
};

export const LockedWhileUpdating: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithWordBank,
        downloadAvailability: "available",
        job: job("transformations.dismiss", "running"),
      }),
      { actionIsPending: true },
    ),
  },
  play: openDownloadMenu,
};

export const Unavailable: Story = {
  args: {
    state: ready(
      worksheet({
        document: documentWithWordBank,
        downloadAvailability: "unavailable",
      }),
    ),
  },
  play: openDownloadMenu,
};

export const WorksheetRefreshed: Story = {
  args: {
    state: {
      ...scaffoldAdded,
      refreshedResourceDocumentId: scaffoldAdded.value.resourceDocumentId,
    },
  },
};
