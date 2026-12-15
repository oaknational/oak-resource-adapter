import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";

import { AllowanceNotice } from "../AllowanceNotice.js";
import { inDialog } from "./fixtures.js";

const meta = {
  args: {
    allowance: {
      limit: 3,
      remaining: 3,
      resetsAt: "2027-01-01T00:00:00Z",
      tier: "limited",
    },
    onBack: fn(),
    onContinue: fn(),
  },
  component: AllowanceNotice,
  decorators: [inDialog],
  parameters: { layout: "fullscreen" },
  title: "Dialog/Allowance",
} satisfies Meta<typeof AllowanceNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FirstAdaptation: Story = {};

export const SomeLeft: Story = {
  args: {
    allowance: {
      limit: 3,
      remaining: 1,
      resetsAt: "2027-01-01T00:00:00Z",
      tier: "limited",
    },
  },
};

export const NoneLeft: Story = {
  args: {
    allowance: {
      limit: 3,
      remaining: 0,
      resetsAt: "2027-01-01T00:00:00Z",
      tier: "limited",
    },
  },
};
