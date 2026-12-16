import type { Preview } from "@storybook/nextjs-vite";
import {
  OakGlobalStyle,
  OakThemeProvider,
  oakDefaultTheme,
} from "@oaknational/oak-components";
import { fn, mocked, sb } from "storybook/test";

import { useResourceDownload } from "../src/useResourceDownload.js";

sb.mock("../src/capabilities/worksheet-scaffolding/scaffoldTips.ts", {
  spy: true,
});
sb.mock("../src/useResourceDownload.ts");

const preview: Preview = {
  beforeEach: () => {
    mocked(useResourceDownload).mockReturnValue({
      download: fn(async () => undefined),
      state: { phase: "idle" },
      tooLargeKeys: new Set<string>(),
    });
  },
  decorators: [
    (Story) => (
      <OakThemeProvider theme={oakDefaultTheme}>
        <OakGlobalStyle />
        <Story />
      </OakThemeProvider>
    ),
  ],
  parameters: {
    a11y: {
      // WCAG 2.2 AA's target size check, which axe leaves off by default.
      config: { rules: [{ enabled: true, id: "target-size" }] },
      test: "error",
    },
  },
};

export default preview;
