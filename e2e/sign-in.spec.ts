import { setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";

// @deployment-safe criteria: docs/DEVELOPMENT.md, "Testing a deployed candidate".

// The form needs Clerk's settings, and @clerk/testing retries a refused request
// with up to 4s of backoff, so Playwright's default 5s can run out first.
const clerkUiTimeout = 15_000;

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
});

test(
  "serves the sign-in page Clerk returns to from Google, Microsoft and email links",
  { tag: "@deployment-safe" },
  async ({ page }) => {
    for (const path of ["/sign-in/sso-callback", "/sign-in/verify", "/sign-in"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
    }
    await expect(page.getByLabel("Email address")).toBeVisible({
      timeout: clerkUiTimeout,
    });
  },
);

test(
  "sends a signed-out visit to account setup to the harness's sign-in page",
  { tag: "@deployment-safe" },
  async ({ page, baseURL }) => {
    const signInPage = new URL("/sign-in", baseURL).href;
    await page.goto("/onboarding");
    await expect(page).toHaveURL(
      (url) => `${url.origin}${url.pathname}` === signInPage,
    );
    await expect(page.getByLabel("Email address")).toBeVisible({
      timeout: clerkUiTimeout,
    });
  },
);
