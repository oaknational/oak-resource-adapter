import type { StorybookConfig } from "@storybook/nextjs-vite";

import { packageVersionDefine } from "../packageVersion.js";

// The harness's defaults. oak-components builds its icon URLs from these, and
// the framework inlines NEXT_PUBLIC_ variables from the environment it starts in.
process.env.NEXT_PUBLIC_OAK_ASSETS_HOST ??= "res.cloudinary.com";
process.env.NEXT_PUBLIC_OAK_ASSETS_PATH ??= "oak-web-application/image/upload";

const config: StorybookConfig = {
  addons: ["@storybook/addon-a11y", "@storybook/addon-vitest"],
  core: { disableTelemetry: true },
  framework: "@storybook/nextjs-vite",
  stories: ["../src/**/*.stories.tsx"],
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    define: { ...viteConfig.define, ...packageVersionDefine },
  }),
};

export default config;
