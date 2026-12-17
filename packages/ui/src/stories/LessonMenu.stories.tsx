import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";

import { forgetOnboardingTrip, rememberOnboardingTrip } from "../onboardingTrip.js";
import { ResourceAdapterLauncher } from "../ResourceAdapterLauncher.js";
import { lesson, openMenu } from "./fixtures.js";

const meta = {
  args: {
    account: "ready",
    available: true,
    capabilities: [{ id: "worksheetScaffolding", label: "Scaffold practice tasks" }],
    lesson,
    onFinishSetup: fn(),
    onSelectCapability: fn(),
    onSignIn: fn(),
    teachingMaterials: [
      "additional-glossary",
      "additional-comprehension",
      "additional-starter-quiz",
      "additional-exit-quiz",
    ],
  },
  component: ResourceAdapterLauncher,
  title: "Lesson page/Adapt with AI menu",
} satisfies Meta<typeof ResourceAdapterLauncher>;

export default meta;
type Story = StoryObj<typeof meta>;

const openAiMenu = openMenu("Adapt with AI");

export const Closed: Story = {};

export const Ready: Story = { play: openAiMenu };

export const SignedOut: Story = { args: { account: "signedOut" }, play: openAiMenu };

export const NeedsSetup: Story = { args: { account: "needsSetup" }, play: openAiMenu };

export const TeachingMaterialsOnly: Story = {
  args: { account: "signedOut", available: false },
  play: openAiMenu,
};

export const BackFromSetup: Story = {
  beforeEach: () => {
    rememberOnboardingTrip(lesson);
    return forgetOnboardingTrip;
  },
};
