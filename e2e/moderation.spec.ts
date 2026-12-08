import { expect, type Locator } from "@playwright/test";

import { test } from "./fixtures.js";
import {
  downloadWorksheetXml,
  expectSuggestionsReady,
  openFreshScaffolding,
  scaffoldingLessons,
} from "./helpers.js";

// Not @deployment-safe: each result comes from the deterministic moderator
// results that playwright.config.ts gives the API (docs/MODERATION.md).

// The deterministic model's task glossary definition.
const glossaryDefinition = "Identify what is the same and what is different.";

async function applyScaffold(drawer: Locator, name: string) {
  await drawer.getByRole("button", { name, exact: true }).first().click();
}

function withheldNotice(drawer: Locator) {
  return drawer.getByRole("alert").filter({ hasText: "We can't show this scaffold" });
}

test("shows content guidance on a scaffold until it is accepted", async ({
  page,
  clearLessonAdaptations,
  trackAdaptation,
}) => {
  test.setTimeout(60_000);
  const { drawer, worksheet } = await openFreshScaffolding(
    page,
    scaffoldingLessons.moderationGuidance,
    { clearLessonAdaptations, trackAdaptation },
  );
  await expectSuggestionsReady(drawer);

  await applyScaffold(drawer, "Add a word bank");

  const guidance = worksheet.getByText(
    "Guidance required: This content may require additional consideration before delivery.",
  );
  await expect(guidance).toBeVisible({ timeout: 30_000 });
  const suggestion = worksheet.getByText("Scaffolding suggestion", { exact: true });
  await expect(suggestion).toBeVisible();

  await worksheet.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(guidance).toHaveCount(0);
  await expect(suggestion).toHaveCount(0);
  await expect(
    worksheet.getByRole("button", { name: "Remove scaffold", exact: true }),
  ).toBeVisible();
});

test("withholds a highly sensitive scaffold from the worksheet and its download until a retry passes", async ({
  page,
  clearLessonAdaptations,
  trackAdaptation,
}) => {
  test.setTimeout(90_000);
  const { drawer, worksheet } = await openFreshScaffolding(
    page,
    scaffoldingLessons.moderationHighlySensitive,
    { clearLessonAdaptations, trackAdaptation },
  );
  await expectSuggestionsReady(drawer);
  // An untouched worksheet has no download, so a passing scaffold goes first.
  await applyScaffold(drawer, "Add recall questions");
  await worksheet.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(
    drawer.getByRole("button", { name: "Add a task glossary", exact: true }).first(),
  ).toBeEnabled({ timeout: 30_000 });

  await applyScaffold(drawer, "Add a task glossary");

  const notice = withheldNotice(drawer);
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(notice).toContainText(
    "This content may cover a highly sensitive topic.",
  );
  await expect(
    worksheet.getByRole("button", { name: "Remove scaffold", exact: true }),
  ).toHaveCount(1);
  await expect(worksheet.getByText(glossaryDefinition)).toHaveCount(0);
  await expect(
    drawer.getByRole("button", { name: "Add a word bank", exact: true }).first(),
  ).toBeEnabled();

  const xml = await downloadWorksheetXml(
    page,
    drawer.getByRole("button", { name: "Download worksheet", exact: true }),
  );
  expect(xml).toContain("What do you remember from the lesson");
  expect(xml).not.toContain(glossaryDefinition);

  // The retry is the glossary's second attempt, which passes moderation.
  await notice.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(worksheet.getByText(glossaryDefinition)).toBeVisible({
    timeout: 30_000,
  });
  await expect(notice).toHaveCount(0);
  await expect(
    worksheet.getByText("Scaffolding suggestion", { exact: true }),
  ).toBeVisible();
});

test("withholds a toxic scaffold with its own reason", async ({
  page,
  clearLessonAdaptations,
  trackAdaptation,
}) => {
  test.setTimeout(60_000);
  const { drawer, worksheet } = await openFreshScaffolding(
    page,
    scaffoldingLessons.moderationToxic,
    { clearLessonAdaptations, trackAdaptation },
  );
  await expectSuggestionsReady(drawer);

  await applyScaffold(drawer, "Add sentence starters");

  const notice = withheldNotice(drawer);
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(notice).toContainText(
    "This content may not be suitable for use in the classroom.",
  );
  await expect(
    worksheet.getByRole("button", { name: "Accept", exact: true }),
  ).toHaveCount(0);
});

test("offers to try again when applying a scaffold fails", async ({
  page,
  clearLessonAdaptations,
  trackAdaptation,
}) => {
  test.setTimeout(60_000);
  // A real moderation failure fails its job, and the Workflow SDK then logs a
  // FatalError, which fails CI's browser job (.github/workflows/ci.yml). The
  // failed state is written into the responses instead, so the apply never
  // reaches the API; execution.test.ts covers the failure itself.
  const failedApply = {
    attemptId: "55555555-5555-4555-8555-555555555555",
    failureMessage: "The background job failed while executing.",
    id: "77777777-7777-4777-8777-777777777777",
    kind: "suggestions.apply",
    status: "failed",
  };
  let latestState: Record<string, unknown> | undefined;
  let applied = false;
  await page.route(/worksheetScaffolding\.(get|open)(?:\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const entry of Array.isArray(body) ? body : [body]) {
      const data = entry.result?.data;
      const state = data?.state ?? data;
      if (typeof state?.adaptationId === "string") {
        if (applied) state.job = failedApply;
        latestState = state;
      }
    }
    await route.fulfill({ response, json: body });
  });
  await page.route(/worksheetScaffolding\.applySuggestion(?:\?|$)/, async (route) => {
    if (latestState === undefined) throw new Error("No scaffolding state was read.");
    applied = true;
    await route.fulfill({
      json: [{ result: { data: { ...latestState, job: failedApply } } }],
    });
  });

  const { drawer, worksheet } = await openFreshScaffolding(
    page,
    scaffoldingLessons.moderationFailing,
    { clearLessonAdaptations, trackAdaptation },
  );
  await expectSuggestionsReady(drawer);

  await applyScaffold(drawer, "Add sentence frames");

  const failure = drawer.getByRole("alert");
  await expect(
    failure.getByRole("heading", { name: "We can't show this scaffold" }),
  ).toBeVisible();
  await expect(
    failure.getByRole("button", { name: "Try again", exact: true }),
  ).toBeEnabled();
  await expect(
    worksheet.getByRole("button", { name: "Accept", exact: true }),
  ).toHaveCount(0);
});
