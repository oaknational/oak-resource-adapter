import { expect, test } from "@playwright/test";

// @deployment-safe criteria: docs/DEVELOPMENT.md, "Testing a deployed candidate".

test(
  "serves the sign-in page Clerk returns to after a Google or Microsoft sign-in",
  { tag: "@deployment-safe" },
  async ({ page }) => {
    for (const path of ["/sign-in/sso-callback", "/sign-in"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
    }
    await expect(page.getByLabel("Email address")).toBeVisible();
  },
);
