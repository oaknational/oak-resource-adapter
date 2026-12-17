import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { mocked, within } from "storybook/test";

import {
  pickScaffoldTip,
  SCAFFOLD_TIPS,
} from "../capabilities/worksheet-scaffolding/scaffoldTips.js";
import { inDialog, job, ready, ScaffoldingView, worksheet } from "./fixtures.js";

const meta = {
  args: {
    state: ready(worksheet({ job: job("suggestions.generate", "running") }), {
      preparingFirstSuggestions: true,
    }),
  },
  component: ScaffoldingView,
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
  title: "Dialog/Loading",
} satisfies Meta<typeof ScaffoldingView>;

export default meta;
type Story = StoryObj<typeof meta>;

function showingTip(tip: string): Story {
  return {
    beforeEach: () => {
      mocked(pickScaffoldTip).mockReturnValue(tip);
    },
    play: async ({ canvasElement }) => {
      await within(canvasElement.ownerDocument.body).findByText(tip);
    },
  };
}

export const LoadingWorksheet: Story = {
  ...showingTip(SCAFFOLD_TIPS[0]),
  args: { state: { status: "loading" } },
};

export const PreparingScaffolds: Story = showingTip(SCAFFOLD_TIPS[1]);

export const TipUndo: Story = showingTip(SCAFFOLD_TIPS[2]);

export const TipOriginalNeverChanges: Story = showingTip(SCAFFOLD_TIPS[3]);

export const TipSavedForLater: Story = showingTip(SCAFFOLD_TIPS[4]);
