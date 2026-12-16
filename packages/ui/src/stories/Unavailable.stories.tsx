import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";

import { ResourceAdapterUnavailableMessage } from "../ResourceAdapterErrorBoundary.js";
import { inDialog } from "./fixtures.js";

const meta = {
  args: { onTryAgain: fn(), testId: "unavailable" },
  component: ResourceAdapterUnavailableMessage,
  title: "Dialog/Unavailable",
} satisfies Meta<typeof ResourceAdapterUnavailableMessage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CouldNotCheckAccount: Story = {
  args: {
    message: "We couldn't check your account. The rest of the page still works.",
  },
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
};

/** Shown on the lesson page in place of the dialog. */
export const DialogCrashed: Story = {
  args: {
    focusOnMount: true,
    message:
      "An unexpected problem closed this dialog. The rest of the page still works.",
    onDismiss: fn(),
  },
};
