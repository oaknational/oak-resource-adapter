import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";

import { DialogLoading } from "../DialogLoading.js";
import { TermsView } from "../TermsView.js";
import { inDialog } from "./fixtures.js";

const meta = {
  args: { isAccepting: false, onAccept: fn(), onBack: fn(), problem: null },
  component: TermsView,
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
  title: "Dialog/Terms",
} satisfies Meta<typeof TermsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Terms: Story = {};

export const Accepting: Story = { args: { isAccepting: true } };

export const AcceptFailed: Story = { args: { problem: "acceptFailed" } };

export const Outdated: Story = { args: { problem: "outdated" } };

export const CheckingAccount: Story = {
  render: () => <DialogLoading heading="Loading…" />,
};
