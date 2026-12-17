// @vitest-environment jsdom
import { ResourceAdapterApiError } from "../../errors.js";
import { type ReactNode } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { OakThemeProvider, oakDefaultTheme } from "@oaknational/oak-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "@testing-library/user-event";
import type { ResourceDocument } from "@oaknational/resource-document";

import { ResourceAdapterDialog } from "../../ResourceAdapterDialog.js";
import type { ResourceAdapterDialogProps } from "../../ResourceAdapterDialog.js";
import {
  prepareWorksheetExport,
  acceptWorksheetScaffoldingReview,
  applyWorksheetScaffoldingSuggestion,
  getWorksheetScaffolding,
  openWorksheetScaffolding,
  enqueueWorksheetScaffoldingRemoval,
  retryWorksheetScaffoldingSuggestions,
  retryWorksheetScaffoldingTransformation,
  enqueueWorksheetScaffoldingDismissal,
  undoWorksheetScaffoldingReview,
} from "../../worksheetScaffolding.js";
import type {
  TeacherAllowance,
  WorksheetScaffoldingState,
  WorksheetScaffoldingEntry,
} from "@oaknational/resource-adapter-contracts/internal";
import type { LessonContext, ResourceAdapterCapability } from "../../publicTypes.js";
import { SCAFFOLD_TIPS } from "./scaffoldTips.js";
import { FEEDBACK_FORM_URL } from "../../ResourceAdapterDialog.js";

// Full-dialog renders share CPU with the package's other jsdom workers.
vi.setConfig({ testTimeout: 10_000 });

vi.mock("../../terms.js", () => ({
  acceptTerms: () => Promise.resolve({ accepted: true }),
  getTermsState: () => Promise.resolve({ accepted: true }),
}));

vi.mock("../../worksheetScaffolding.js", () => ({
  prepareWorksheetExport: vi.fn(),
  acceptWorksheetScaffoldingReview: vi.fn(),
  applyWorksheetScaffoldingSuggestion: vi.fn(),
  getWorksheetScaffolding: vi.fn(),
  openWorksheetScaffolding: vi.fn(),
  enqueueWorksheetScaffoldingRemoval: vi.fn(),
  retryWorksheetScaffoldingSuggestions: vi.fn(),
  retryWorksheetScaffoldingTransformation: vi.fn(),
  enqueueWorksheetScaffoldingDismissal: vi.fn(),
  undoWorksheetScaffoldingReview: vi.fn(),
}));

const openWorksheetScaffoldingMock = vi.mocked(openWorksheetScaffolding);
const removeContributionMock = vi.mocked(enqueueWorksheetScaffoldingRemoval);
const getWorksheetScaffoldingMock = vi.mocked(getWorksheetScaffolding);
const applySuggestionMock = vi.mocked(applyWorksheetScaffoldingSuggestion);
const acceptReviewMock = vi.mocked(acceptWorksheetScaffoldingReview);
const retrySuggestionsMock = vi.mocked(retryWorksheetScaffoldingSuggestions);
const retryTransformationMock = vi.mocked(retryWorksheetScaffoldingTransformation);
const dismissTargetMock = vi.mocked(enqueueWorksheetScaffoldingDismissal);
const undoReviewMock = vi.mocked(undoWorksheetScaffoldingReview);
const apiBaseUrl = "https://resource-adapter-api.example";
const getToken = async () => "clerk-token";

const lesson: LessonContext = {
  lessonSlug: "adding-fractions",
  programmeSlug: "ks2-maths",
  title: "Adding fractions",
  subjectSlug: "maths",
  keyStageSlug: "ks2",
  yearGroupSlug: "year-6",
  availableResources: ["worksheet"],
};

const capability: ResourceAdapterCapability = {
  id: "worksheetScaffolding",
  label: "Scaffold practice tasks",
  resourceType: "worksheet",
};

const sourceDocument: ResourceDocument = {
  schemaVersion: "0.1",
  id: "oak:worksheet:adding-fractions:pupil",
  profile: "worksheet.v0",
  language: "en-GB",
  metadata: { title: "Adding fractions worksheet" },
  content: [
    {
      id: "title",
      type: "heading",
      level: 1,
      content: [{ type: "text", text: "Adding fractions worksheet" }],
    },
    {
      id: "question-1",
      type: "question",
      label: "1",
      children: [
        {
          id: "question-1-text",
          type: "paragraph",
          content: [{ type: "text", text: "What is one half plus one quarter?" }],
        },
      ],
    },
  ],
  answers: [],
  assets: [],
  provenance: {
    source: { system: "oak", id: "adding-fractions" },
    producer: { name: "test", version: "1" },
  },
  diagnostics: [],
};

function dialogProps(
  overrides: Partial<ResourceAdapterDialogProps> = {},
): ResourceAdapterDialogProps {
  return {
    apiBaseUrl,
    capability,
    getToken,
    isOpen: true,
    lesson,
    onClose: vi.fn(),
    onFinishSetup: vi.fn(),
    ...overrides,
  };
}

function renderWithTheme(children: ReactNode) {
  const result = render(
    <OakThemeProvider theme={oakDefaultTheme}>{children}</OakThemeProvider>,
  );

  return {
    ...result,
    rerenderWithTheme: (next: ReactNode) =>
      result.rerender(
        <OakThemeProvider theme={oakDefaultTheme}>{next}</OakThemeProvider>,
      ),
  };
}

function renderDialog(overrides: Partial<ResourceAdapterDialogProps> = {}) {
  const props = dialogProps(overrides);
  const { rerenderWithTheme } = renderWithTheme(<ResourceAdapterDialog {...props} />);

  return {
    props,
    rerender(nextOverrides: Partial<ResourceAdapterDialogProps>) {
      rerenderWithTheme(<ResourceAdapterDialog {...props} {...nextOverrides} />);
    },
  };
}

/**
 * Reports the summary panel as scrolled out of view, so the bar takes over, and
 * returns a way to scroll it back.
 */
function scrollPanelAway() {
  const observed: Array<() => void> = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        const report = (isIntersecting: boolean) =>
          this.callback(
            [
              {
                boundingClientRect: { top: isIntersecting ? 10 : -10 },
                isIntersecting,
                rootBounds: { height: 800 },
                target,
              } as unknown as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
        observed.push(() => report(true));
        report(false);
      }
      disconnect() {}
      unobserve() {}
    },
  );
  return {
    scrollPanelBack: () =>
      act(() => {
        for (const bringBack of observed) bringBack();
      }),
  };
}

async function openMoreOptions() {
  await userEvent.click(await screen.findByRole("button", { name: "More options" }));
}

async function chooseMoreOption(name: RegExp) {
  await openMoreOptions();
  await userEvent.click(await screen.findByRole("menuitem", { name }));
}

const REFRESH_SUGGESTIONS = /^Refresh suggestions/;
const START_AGAIN = /^Start again/;

async function confirmStartAgain() {
  await chooseMoreOption(START_AGAIN);
  await userEvent.click(
    await screen.findByRole("button", { name: "Yes, start again" }),
  );
}

function readyState(
  overrides: Partial<WorksheetScaffoldingState> = {},
): WorksheetScaffoldingState {
  return {
    adaptationId: "adaptation-1",
    modelWorkBlocked: null,
    resourceDocumentId: "11111111-1111-4111-8111-111111111111",
    downloadAvailability: "original",
    document: sourceDocument,
    job: null,
    pendingReview: null,
    suggestions: [],
    withheld: null,
    scaffoldNames: {},
    ...overrides,
  };
}

function anHourFromNow(): string {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}

const fullAccess = { tier: "full" } as const;

function limitedAllowance(remaining: number, resetsAt = "2099-11-01T00:00:00.000Z") {
  return { limit: 3, remaining, resetsAt, tier: "limited" } as const;
}

function opened(
  state: WorksheetScaffoldingState,
  allowance: TeacherAllowance = fullAccess,
) {
  return { allowance, outcome: "opened", state } as const;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

const wordBankSuggestion = {
  id: "suggestion-1",
  inputs: [
    {
      id: "supportLevel",
      kind: "choice",
      label: "Support level",
      options: [
        {
          description: "Lists the words a pupil needs, without definitions.",
          label: "Add a word bank",
          value: "low",
        },
        {
          description: "Lists the words with a short definition of each.",
          label: "Add a word bank with definitions",
          value: "mid",
        },
      ],
    },
  ],
  kind: "scaffold-add-word-bank",
  label: "Add a word bank",
  params: { supportLevel: "low" },
  reason: "This question depends on recalling several topic words.",
  targetBlockId: "question-1",
} as const;

const generatedJob = {
  failureMessage: null,
  id: "job-1",
  kind: "suggestions.generate",
  status: "succeeded",
} as const;

const readyWithSuggestion = readyState({
  job: generatedJob,
  suggestions: [wordBankSuggestion],
});

const readyWithGroupedSuggestions = readyState({
  job: generatedJob,
  suggestions: [
    wordBankSuggestion,
    {
      id: "suggestion-2",
      kind: "scaffold-add-recall-questions",
      label: "Add recall questions",
      params: { supportLevel: "medium" },
      reason: "A short recall prompt would help pupils retrieve prior knowledge.",
      targetBlockId: "question-1",
    },
  ],
});

const documentWithPendingScaffold: ResourceDocument = {
  ...sourceDocument,
  content: sourceDocument.content.map((node) =>
    node.id === "question-1" && node.type === "question"
      ? {
          ...node,
          children: [
            ...node.children,
            {
              id: "word-bank-1",
              type: "definitionList" as const,
              lead: [{ type: "text" as const, text: "Word bank" }],
              entries: [
                {
                  term: [{ type: "text" as const, text: "denominator" }],
                  definition: [
                    { type: "text" as const, text: "The number below the line." },
                  ],
                },
              ],
              extensions: { "oak:contribution": "contribution-1" },
            },
          ],
        }
      : node,
  ),
};

const readyWithPendingReview = readyState({
  document: documentWithPendingScaffold,
  pendingReview: {
    attemptId: "attempt-1",
    contentGuidance: [],
    contributionId: "contribution-1",
    kind: "scaffold-add-word-bank",
    label: "Add a word bank",
    reason: "This question depends on recalling several topic words.",
    supportLevel: "low",
    targetBlockId: "question-1",
  },
});

const readyWithAcceptedScaffold = readyState({
  document: documentWithPendingScaffold,
});

const documentWithTwoScaffolds: ResourceDocument = {
  ...documentWithPendingScaffold,
  content: [
    ...documentWithPendingScaffold.content,
    {
      content: [{ type: "text", text: "Earlier support" }],
      extensions: { "oak:contribution": "contribution-0" },
      id: "earlier-support",
      type: "paragraph",
    },
  ],
};

const readyWithPendingReviewBesideAccepted = readyState({
  document: documentWithTwoScaffolds,
  pendingReview: readyWithPendingReview.pendingReview,
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  openWorksheetScaffoldingMock.mockResolvedValue(opened(readyState()));
  applySuggestionMock.mockResolvedValue(
    readyState({
      job: {
        failureMessage: null,
        id: "job-1",
        kind: "suggestions.apply",
        status: "queued",
      },
    }),
  );
  getWorksheetScaffoldingMock.mockResolvedValue(readyState());
  acceptReviewMock.mockResolvedValue({
    ...readyWithPendingReview,
    pendingReview: null,
  });
  retrySuggestionsMock.mockResolvedValue({
    ...readyWithSuggestion,
    job: {
      failureMessage: null,
      id: "suggestion-retry-job-1",
      kind: "suggestions.generate",
      status: "queued",
    },
  });
  retryTransformationMock.mockResolvedValue({
    ...readyWithPendingReview,
    job: {
      failureMessage: null,
      id: "retry-job-1",
      kind: "transformations.retry",
      status: "queued",
    },
  });
  removeContributionMock.mockResolvedValue({
    ...readyWithAcceptedScaffold,
    job: {
      failureMessage: null,
      id: "remove-job-1",
      kind: "transformations.remove",
      status: "queued",
    },
  });
  dismissTargetMock.mockResolvedValue({
    ...readyWithSuggestion,
    job: {
      failureMessage: null,
      id: "dismiss-job-1",
      kind: "transformations.dismiss",
      status: "queued",
    },
    suggestions: [],
  });
  undoReviewMock.mockResolvedValue(readyWithSuggestion);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("WorksheetScaffoldingWorkflow", () => {
  it("loads and renders the capability source document", async () => {
    const open = deferred<WorksheetScaffoldingEntry>();
    openWorksheetScaffoldingMock.mockReturnValueOnce(open.promise);
    const { props } = renderDialog();

    const announcement = await screen.findByRole("status", {
      name: "Worksheet status",
    });
    expect(announcement).toHaveTextContent(/^Loading your worksheet…$/);
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Loading your worksheet…" }),
      ).toHaveFocus(),
    );
    expect(
      screen.queryByRole("button", { name: "Back to lesson" }),
    ).not.toBeInTheDocument();
    await act(async () => {
      open.resolve(opened(readyState()));
    });
    const worksheet = await screen.findByRole("article", {
      name: "Adding fractions worksheet",
    });
    expect(worksheet).toBeVisible();
    expect(screen.getByRole("status", { name: "Worksheet status" })).toBe(announcement);
    await waitFor(() =>
      expect(screen.getByTestId("worksheet-scaffolding-workflow")).toHaveFocus(),
    );
    expect(screen.getByText("What is one half plus one quarter?")).toBeVisible();
    expect(screen.getByRole("button", { name: "Back to lesson" })).toBeVisible();
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledWith({
      apiBaseUrl: props.apiBaseUrl,
      getToken: expect.any(Function),
      lesson: props.lesson,
      spendConfirmed: false,
    });
    await expect(
      openWorksheetScaffoldingMock.mock.calls[0]?.[0].getToken(),
    ).resolves.toBe("clerk-token");
  });

  it("heads the summary panel with the capability and holds the download in it", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithAcceptedScaffold),
    );
    renderDialog();

    await screen.findByRole("article", { name: "Adding fractions worksheet" });
    const panel = screen.getByTestId("worksheet-scaffolding-summary");

    expect(
      within(panel).getByRole("heading", { level: 3, name: "Scaffold practice tasks" }),
    ).toBeVisible();
    expect(
      await within(panel).findByRole("button", { name: "Download worksheet" }),
    ).toBeVisible();
  });

  it("offers the download only once a scaffold has been added", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    await screen.findByRole("button", { name: "Add to worksheet" });

    expect(
      screen.queryByRole("button", { name: "Download worksheet" }),
    ).not.toBeInTheDocument();
  });

  it("goes back to the lesson through the dialog's close path", async () => {
    const onAnalyticsEvent = vi.fn();
    const { props } = renderDialog({ onAnalyticsEvent });

    await userEvent.click(
      await screen.findByRole("button", { name: "Back to lesson" }),
    );

    expect(props.onClose).toHaveBeenCalledOnce();
    expect(onAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Resource Adapter Closed",
        componentType: "resource_adapter_dialog",
      }),
    );
  });

  it("opens the feedback form in a new tab and says so", async () => {
    renderDialog();

    const link = await screen.findByRole("link", {
      name: "your feedback (opens in a new tab)",
    });

    expect(link).toHaveAttribute("href", FEEDBACK_FORM_URL);
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("shows a suggestion beside its question and applies the chosen level", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    applySuggestionMock.mockReturnValueOnce(
      deferred<WorksheetScaffoldingState>().promise,
    );
    renderDialog();

    await screen.findByRole("article", { name: "Adding fractions worksheet" });
    const readyBanner = screen.getByTestId("worksheet-scaffolding-summary");
    expect(readyBanner).toBeVisible();
    expect(readyBanner).not.toHaveStyle({ position: "sticky" });
    expect(screen.getByRole("status", { name: "Worksheet status" })).toHaveTextContent(
      "One suggestion is ready below. Add it if your pupils need it, then download the worksheet.",
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );

    expect(screen.getByTestId("worksheet-scaffolding-local-spinner")).toBeVisible();
    expect(screen.getByText("Working on it…")).toBeVisible();
    await openMoreOptions();
    expect(
      screen.queryByRole("menuitem", { name: START_AGAIN }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: REFRESH_SUGGESTIONS })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(
      screen.queryByRole("button", { name: "Not needed" }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId("worksheet-scaffolding-summary")).getByText(
        "Applying scaffold",
      ),
    ).toBeVisible();
    expect(screen.getByRole("status", { name: "Worksheet status" })).toHaveTextContent(
      "One suggestion is ready below. Add it if your pupils need it, then download the worksheet.",
    );
    expect(applySuggestionMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      getToken: expect.any(Function),
      params: { supportLevel: "low" },
      suggestionId: "suggestion-1",
    });
  });

  it("applies the support level named on the button", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank with definitions" }),
    );

    expect(applySuggestionMock).toHaveBeenCalledWith(
      expect.objectContaining({ params: { supportLevel: "mid" } }),
    );
  });

  it("offers each support level as its own button", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    renderDialog();

    const group = await screen.findByRole("group", { name: "Suggested scaffolds" });

    expect(
      within(group)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Add a word bank", "Add a word bank with definitions", "Not needed"]);
  });

  it("offers one button when a suggestion has only one option", async () => {
    const [supportLevel] = wordBankSuggestion.inputs;
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: generatedJob,
          suggestions: [
            {
              ...wordBankSuggestion,
              inputs: [{ ...supportLevel, options: [supportLevel.options[0]] }],
            },
          ],
        }),
      ),
    );
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );

    expect(applySuggestionMock).toHaveBeenCalledWith(
      expect.objectContaining({ params: { supportLevel: "low" } }),
    );
  });

  it("counts current suggestions separately from added scaffolds", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithPendingReview,
        suggestions: readyWithSuggestion.suggestions,
      }),
    );
    renderDialog();

    await screen.findByText("Suggested by Aila");
    const statusBanner = screen.getByTestId("worksheet-scaffolding-summary");
    expect(
      within(statusBanner).getByText(
        "2 suggestions are ready below. Add the ones your pupils need, then download the worksheet.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("status", { name: "Worksheet status" })).toHaveTextContent(
      "2 suggestions are ready below. Add the ones your pupils need, then download the worksheet.",
    );
    expect(
      screen.queryByText(
        "Review the worksheet and choose any scaffolds that suit your class.",
      ),
    ).not.toBeInTheDocument();
  });

  it("groups suggestions that target the same document point", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithGroupedSuggestions),
    );
    renderDialog();

    const group = await screen.findByRole("group", { name: "Suggested scaffolds" });

    expect(
      within(group)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([
      "Add a word bank",
      "Add a word bank with definitions",
      "Add recall questions",
      "Not needed",
    ]);

    const progress = within(group).getByRole("status");
    expect(progress).toBeEmptyDOMElement();

    await userEvent.click(
      within(group).getByRole("button", { name: "Add a word bank" }),
    );

    expect(within(group).queryByRole("button")).not.toBeInTheDocument();
    expect(progress).toHaveTextContent("Working on it…");
  });

  it("requests replacement suggestions with a fresh request identifier", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    renderDialog();

    await openMoreOptions();
    const refresh = screen.getByRole("menuitem", { name: REFRESH_SUGGESTIONS });
    expect(refresh).toHaveTextContent(
      "Refresh suggestions (1)Replaces the ones you haven't added yet",
    );
    await userEvent.click(refresh);

    expect(retrySuggestionsMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      getToken: expect.any(Function),
      requestId: expect.any(String),
    });
  });

  it("withholds fresh suggestions while a scaffold awaits review", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    await screen.findByRole("button", { name: "Add to worksheet" });
    await openMoreOptions();

    expect(screen.getByRole("menuitem", { name: START_AGAIN })).toBeEnabled();
    expect(
      screen.queryByRole("menuitem", { name: REFRESH_SUGGESTIONS }),
    ).not.toBeInTheDocument();
  });

  it("says when to come back and keeps the worksheet when model work is refused", async () => {
    const modelWorkBlocked = {
      kind: "model_jobs_24h",
      retryAt: anHourFromNow(),
    } as const;
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({ ...readyWithSuggestion, modelWorkBlocked }),
    );
    renderDialog();

    expect(
      await screen.findByText("You've reached your fair usage limit"),
    ).toBeVisible();
    expect(
      screen.getByText(
        `You can add scaffolds again after ${new Intl.DateTimeFormat("en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(modelWorkBlocked.retryAt))}.`,
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "More options" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a word bank" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Not needed" })).toBeEnabled();
    expect(getWorksheetScaffoldingMock).not.toHaveBeenCalled();
  });

  it("says Adapt with AI is unavailable and keeps the worksheet while paused", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithSuggestion,
        modelWorkBlocked: { kind: "model_invocation_paused" },
      }),
    );
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });

    expect(
      await screen.findByText("Adapt with AI is unavailable right now"),
    ).toBeVisible();
    expect(screen.getByText("Try adding scaffolds again later.")).toBeVisible();
    expect(
      screen.getByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Add a word bank" })).toBeDisabled();
    expect(onAnalyticsEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: "Usage Limit Reached" }),
    );
  });

  it("lifts the refusal once its retry time passes, without reopening", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithSuggestion,
        modelWorkBlocked: {
          kind: "model_jobs_24h",
          retryAt: new Date(Date.now() + 1000).toISOString(),
        },
      }),
    );
    renderDialog();

    expect(
      await screen.findByRole("button", { name: "Add a word bank" }),
    ).toBeDisabled();
    expect(
      await screen.findByRole("button", { name: "More options" }, { timeout: 5000 }),
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: "Add a word bank" })).toBeEnabled();
    expect(
      screen.queryByText("You've reached your fair usage limit"),
    ).not.toBeInTheDocument();
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a pending scaffold's review open but its retry closed when model work is refused", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithPendingReview,
        modelWorkBlocked: {
          kind: "model_jobs_24h",
          retryAt: anHourFromNow(),
        },
      }),
    );
    renderDialog();

    expect(await screen.findByRole("button", { name: "Try another" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add to worksheet" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  it("continues polling a running job even when model work was refused", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: { ...generatedJob, status: "running" },
          modelWorkBlocked: {
            kind: "model_jobs_24h",
            retryAt: anHourFromNow(),
          },
        }),
      ),
    );
    getWorksheetScaffoldingMock.mockResolvedValueOnce(readyWithSuggestion);
    renderDialog();

    await screen.findByRole("group", { name: "Suggested scaffolds" });
    expect(getWorksheetScaffoldingMock).toHaveBeenCalledTimes(1);
  });

  it.each(["queued", "running"] as const)(
    "prevents replacement suggestions while generation is %s",
    async (status) => {
      const pending = deferred<WorksheetScaffoldingState>();
      openWorksheetScaffoldingMock.mockResolvedValueOnce(
        opened({
          ...readyWithSuggestion,
          job: { ...generatedJob, status },
        }),
      );
      getWorksheetScaffoldingMock.mockReturnValueOnce(pending.promise);
      renderDialog();

      await screen.findByRole("heading", { name: "Preparing your scaffolds…" });
      expect(
        screen.queryByRole("button", { name: "More options" }),
      ).not.toBeInTheDocument();
      expect(retrySuggestionsMock).not.toHaveBeenCalled();
    },
  );

  it("can mark a suggestion target as not requiring a scaffold", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    renderDialog();

    await userEvent.click(await screen.findByRole("button", { name: "Not needed" }));

    expect(dismissTargetMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      getToken: expect.any(Function),
      targetBlockId: "question-1",
    });
  });

  it("shows application progress at the document insertion point", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: generatedJob,
          suggestions: [{ ...wordBankSuggestion, targetBlockId: null }],
        }),
      ),
    );
    renderDialog();

    const worksheet = await screen.findByRole("article", {
      name: "Adding fractions worksheet",
    });
    const group = screen.getByRole("group", { name: "Suggested scaffolds" });
    expect(group.compareDocumentPosition(worksheet)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    await userEvent.click(
      within(group).getByRole("button", { name: "Add a word bank" }),
    );

    expect(within(group).getByText("Working on it…")).toBeVisible();
  });

  it("starts again from the summary panel once the teacher confirms", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithPendingReviewBesideAccepted),
    );
    renderDialog();

    const worksheet = await screen.findByRole("article", {
      name: "Adding fractions worksheet",
    });
    await chooseMoreOption(START_AGAIN);
    const confirmation = screen.getByRole("group", { name: "Start again?" });
    expect(confirmation).toHaveFocus();
    expect(confirmation).toHaveAccessibleDescription(
      "This removes 1 added scaffold and the one you're reviewing. You can't undo this.",
    );
    expect(confirmation.compareDocumentPosition(worksheet)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce();

    await userEvent.click(
      within(confirmation).getByRole("button", { name: "Yes, start again" }),
    );

    await waitFor(() =>
      expect(openWorksheetScaffoldingMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          replacing: {
            adaptationId: "adaptation-1",
            requestId: expect.any(String),
          },
        }),
      ),
    );
  });

  it("keeps the worksheet when Start again is refused while paused", async () => {
    openWorksheetScaffoldingMock
      .mockResolvedValueOnce(opened(readyWithAcceptedScaffold))
      .mockResolvedValueOnce({
        allowance: fullAccess,
        outcome: "reopened",
        state: {
          ...readyWithAcceptedScaffold,
          modelWorkBlocked: { kind: "model_invocation_paused" },
        },
      });
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });
    await screen.findByRole("article", { name: "Adding fractions worksheet" });

    await chooseMoreOption(START_AGAIN);
    await userEvent.click(screen.getByRole("button", { name: "Yes, start again" }));

    expect(
      await screen.findByText("Adapt with AI is unavailable right now"),
    ).toBeVisible();
    expect(
      screen.getByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
    expect(
      onAnalyticsEvent.mock.calls.filter(
        ([event]) => event.name === "Adaptation Started",
      ),
    ).toHaveLength(1);
  });

  it("closes More options on Escape without closing the dialog", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithAcceptedScaffold),
    );
    const { props } = renderDialog();

    await openMoreOptions();
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "More options" })).toHaveFocus(),
    );
  });

  it("asks before a failure's Start again discards added scaffolds", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithAcceptedScaffold,
        job: { ...generatedJob, status: "failed" },
      }),
    );
    renderDialog();

    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Start again" }));
    const confirmation = screen.getByRole("group", { name: "Start again?" });
    expect(confirmation).toHaveFocus();
    expect(confirmation).toHaveAccessibleDescription(
      "This removes 1 added scaffold. You can't undo this.",
    );
    expect(alert).not.toContainElement(confirmation);

    await userEvent.click(screen.getByRole("button", { name: "Keep my scaffolds" }));
    expect(alert).toHaveFocus();
    expect(screen.getByRole("button", { name: "Remove scaffold" })).toBeVisible();
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce();

    await userEvent.click(within(alert).getByRole("button", { name: "Start again" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, start again" }));
    await waitFor(() =>
      expect(openWorksheetScaffoldingMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          replacing: { adaptationId: "adaptation-1", requestId: expect.any(String) },
        }),
      ),
    );
  });

  it("shows a suggestion being applied in the bar", async () => {
    scrollPanelAway();
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    applySuggestionMock.mockReturnValueOnce(
      deferred<WorksheetScaffoldingState>().promise,
    );
    renderDialog();

    const bar = await screen.findByTestId("worksheet-scaffolding-bar");
    expect(bar).toHaveTextContent("0 scaffolds added · 1 to review");
    await userEvent.click(screen.getByRole("button", { name: "Add a word bank" }));

    expect(bar).toHaveTextContent("Applying scaffold");
  });

  it("says in the bar's download menu why downloads are locked", async () => {
    scrollPanelAway();
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithPendingReviewBesideAccepted,
        downloadAvailability: "review",
      }),
    );
    renderDialog();

    const bar = await screen.findByTestId("worksheet-scaffolding-bar");
    await userEvent.click(within(bar).getByRole("button", { name: "Download" }));
    expect(
      within(bar).getByRole("menuitem", {
        name: "Add the scaffold under review to the worksheet or undo it to access downloads",
      }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("keeps the bar while a failure is shown", async () => {
    scrollPanelAway();
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithAcceptedScaffold,
        downloadAvailability: "available",
        job: { ...generatedJob, status: "failed" },
      }),
    );
    renderDialog();

    await screen.findByRole("alert");
    const bar = await screen.findByTestId("worksheet-scaffolding-bar");
    expect(bar).toHaveTextContent("1 scaffold added · 0 to review");
    expect(within(bar).getByRole("button", { name: "Download" })).toBeEnabled();
  });

  it("closes a confirmation for good once there is nothing left to remove", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    applySuggestionMock.mockResolvedValueOnce(readyWithPendingReview);
    renderDialog();

    await chooseMoreOption(START_AGAIN);
    expect(screen.getByRole("group", { name: "Start again?" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );
    expect(
      await screen.findByRole("button", { name: "Add to worksheet" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("group", { name: "Start again?" }),
    ).not.toBeInTheDocument();
  });

  it("does not carry a confirmation over to another lesson's worksheet", async () => {
    openWorksheetScaffoldingMock
      .mockResolvedValueOnce(opened(readyWithAcceptedScaffold))
      .mockResolvedValueOnce(
        opened({ ...readyWithAcceptedScaffold, adaptationId: "adaptation-2" }),
      );
    const { rerender } = renderDialog();

    await chooseMoreOption(START_AGAIN);
    expect(screen.getByRole("group", { name: "Start again?" })).toBeVisible();
    rerender({ lesson: { ...lesson, lessonSlug: "another-lesson" } });

    await waitFor(() => expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "More options" })).toBeVisible();
    expect(
      screen.queryByRole("group", { name: "Start again?" }),
    ).not.toBeInTheDocument();
  });

  it("hands focus from the bar to the panel when the panel scrolls back", async () => {
    const { scrollPanelBack } = scrollPanelAway();
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({ ...readyWithAcceptedScaffold, downloadAvailability: "available" }),
    );
    renderDialog();

    const bar = await screen.findByTestId("worksheet-scaffolding-bar");
    within(bar).getByRole("button", { name: "More options" }).focus();
    await scrollPanelBack();

    expect(screen.queryByTestId("worksheet-scaffolding-bar")).not.toBeInTheDocument();
    const panel = screen.getByTestId("worksheet-scaffolding-summary");
    expect(within(panel).getByRole("button", { name: "More options" })).toHaveFocus();
  });

  it("keeps the scaffolds when the teacher backs out of starting again", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithAcceptedScaffold),
    );
    renderDialog();

    await chooseMoreOption(START_AGAIN);
    await userEvent.click(screen.getByRole("button", { name: "Keep my scaffolds" }));

    expect(
      screen.queryByRole("group", { name: "Start again?" }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("worksheet-scaffolding-summary")).toHaveFocus();
    expect(screen.getByRole("button", { name: "Remove scaffold" })).toBeVisible();
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce();
  });

  it("still offers fresh suggestions once a scaffold has been accepted, keeping focus on the menu", async () => {
    const retryJob = {
      failureMessage: null,
      id: "suggestion-retry-job-1",
      kind: "suggestions.generate",
      status: "queued",
    } as const;
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    retrySuggestionsMock.mockResolvedValueOnce({
      ...readyWithAcceptedScaffold,
      job: retryJob,
    });
    getWorksheetScaffoldingMock.mockResolvedValue({
      ...readyWithAcceptedScaffold,
      job: { ...retryJob, status: "succeeded" },
      suggestions: [wordBankSuggestion],
    });
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add to worksheet" }),
    );
    await chooseMoreOption(REFRESH_SUGGESTIONS);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "More options" })).toHaveFocus(),
    );
    expect(retrySuggestionsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        adaptationId: "adaptation-1",
        requestId: expect.any(String),
      }),
    );
    expect(
      await screen.findByRole("button", { name: "Add a word bank" }),
    ).toBeVisible();
    expect(screen.getByText("denominator")).toBeVisible();
  });

  it("offers unfinished work back instead of opening the worksheet", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce({
      allowance: fullAccess,
      outcome: "resumable",
      resumable: {
        adaptationId: "adaptation-9",
        pendingScaffoldCount: 1,
        scaffoldCount: 2,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    });
    renderDialog();

    expect(
      await screen.findByRole("heading", { name: "Carry on with this worksheet?" }),
    ).toBeVisible();
    expect(screen.getByText(/This worksheet has 2 scaffolds/)).toBeVisible();
    expect(screen.getByText(/One scaffold is waiting for your review/)).toBeVisible();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("loads the saved adaptation when the teacher carries on", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce({
      allowance: fullAccess,
      outcome: "resumable",
      resumable: {
        adaptationId: "adaptation-9",
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    });
    getWorksheetScaffoldingMock.mockResolvedValue(readyWithSuggestion);
    renderDialog();

    await userEvent.click(await screen.findByRole("button", { name: "Carry on" }));

    expect(getWorksheetScaffoldingMock).toHaveBeenCalledWith(
      expect.objectContaining({ adaptationId: "adaptation-9" }),
    );
    expect(
      await screen.findByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
  });

  it("keeps one loading screen from loading into preparing suggestions", async () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.99).mockReturnValue(0);
    const open = deferred<WorksheetScaffoldingEntry>();
    openWorksheetScaffoldingMock.mockReturnValueOnce(open.promise);
    getWorksheetScaffoldingMock.mockReturnValue(
      deferred<WorksheetScaffoldingState>().promise,
    );
    renderDialog();

    const heading = await screen.findByRole("heading", {
      name: "Loading your worksheet…",
    });
    await waitFor(() => expect(heading).toHaveFocus());
    await act(async () => {
      open.resolve(opened(readyState({ job: { ...generatedJob, status: "running" } })));
    });

    expect(heading).toHaveTextContent("Preparing your scaffolds…");
    expect(heading).toHaveFocus();
    expect(screen.getByText(SCAFFOLD_TIPS[4])).toBeVisible();
  });

  it("moves focus to the resume choice once it has loaded", async () => {
    const open = deferred<WorksheetScaffoldingEntry>();
    openWorksheetScaffoldingMock.mockReturnValueOnce(open.promise);
    renderDialog();

    await screen.findByRole("heading", { name: "Loading your worksheet…" });
    await act(async () => {
      open.resolve({
        allowance: fullAccess,
        outcome: "resumable",
        resumable: {
          adaptationId: "adaptation-9",
          pendingScaffoldCount: 0,
          scaffoldCount: 1,
          updatedAt: "2026-02-03T09:00:00.000Z",
        },
      });
    });

    await screen.findByRole("button", { name: "Carry on" });
    await waitFor(() =>
      expect(screen.getByTestId("worksheet-scaffolding-workflow")).toHaveFocus(),
    );
  });

  it("shows the loading screen when resumed work is still generating suggestions", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce({
      allowance: fullAccess,
      outcome: "resumable",
      resumable: {
        adaptationId: "adaptation-9",
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    });
    getWorksheetScaffoldingMock.mockResolvedValue(
      readyState({
        adaptationId: "adaptation-9",
        job: {
          failureMessage: null,
          id: "job-2",
          kind: "suggestions.generate",
          status: "running",
        },
      }),
    );
    renderDialog();

    await userEvent.click(await screen.findByRole("button", { name: "Carry on" }));

    expect(
      await screen.findByRole("heading", { name: "Preparing your scaffolds…" }),
    ).toBeVisible();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("replaces the declined adaptation when the teacher starts from the original", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce({
      allowance: fullAccess,
      outcome: "resumable",
      resumable: {
        adaptationId: "adaptation-9",
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    });
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Start from the original" }),
    );

    await waitFor(() =>
      expect(openWorksheetScaffoldingMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          replacing: {
            adaptationId: "adaptation-9",
            requestId: expect.any(String),
          },
        }),
      ),
    );
    expect(
      await screen.findByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
  });

  it("asks a teacher who is not onboarded to finish setting up their account", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce({ outcome: "needsSetup" });
    const onFinishSetup = vi.fn();
    renderDialog({ onFinishSetup });

    expect(await screen.findByText("Your account isn't set up yet")).toBeVisible();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Finish setup" }));
    expect(onFinishSetup).toHaveBeenCalledOnce();
  });

  it("keeps the current resume choice when an older open response arrives", async () => {
    const oldOpen = deferred<WorksheetScaffoldingEntry>();
    openWorksheetScaffoldingMock
      .mockReturnValueOnce(oldOpen.promise)
      .mockResolvedValueOnce({
        allowance: fullAccess,
        outcome: "resumable",
        resumable: {
          adaptationId: "current-adaptation",
          scaffoldCount: 1,
          pendingScaffoldCount: 0,
          updatedAt: "2026-10-01T00:00:00Z",
        },
      });
    const { rerender } = renderDialog();
    await waitFor(() => expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce());
    rerender({ lesson: { ...lesson, lessonSlug: "another-lesson" } });
    await screen.findByRole("button", { name: "Carry on" });
    await act(async () => {
      oldOpen.resolve(opened(readyState()));
    });

    expect(screen.getByRole("button", { name: "Carry on" })).toBeVisible();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  describe("the monthly allowance notice", () => {
    const resumable = {
      allowance: limitedAllowance(2),
      outcome: "resumable",
      resumable: {
        adaptationId: "adaptation-9",
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    } as const;

    const asking = {
      allowance: limitedAllowance(2),
      outcome: "needsSpendConfirmation",
    } as const;

    function openCalls() {
      return openWorksheetScaffoldingMock.mock.calls.map(([options]) => options);
    }

    it("asks before a new adaptation is spent, and spends once the teacher goes on", async () => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce(asking);
      renderDialog();

      await waitFor(() =>
        expect(
          screen.getByRole("heading", {
            name: "You can adapt 2 more resources this month",
          }),
        ).toHaveFocus(),
      );
      expect(screen.queryByRole("article")).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Continue adapting" }));

      expect(
        await screen.findByRole("article", { name: "Adding fractions worksheet" }),
      ).toBeVisible();
      expect(openCalls().map(({ spendConfirmed }) => spendConfirmed)).toEqual([
        false,
        true,
      ]);
    });

    it("shows the pause if ORA stops while the teacher is confirming", async () => {
      openWorksheetScaffoldingMock
        .mockResolvedValueOnce(asking)
        .mockResolvedValueOnce({ outcome: "modelInvocationPaused" });
      const onError = vi.fn();
      const { props } = renderDialog({ onError });

      await userEvent.click(
        await screen.findByRole("button", { name: "Continue adapting" }),
      );

      expect(
        await screen.findByText("Adapt with AI is unavailable right now"),
      ).toBeVisible();
      expect(onError).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "Back to lesson" }));
      expect(props.onClose).toHaveBeenCalledOnce();
    });

    it("closes without spending once the month's adaptations are used", async () => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce({
        allowance: limitedAllowance(0),
        outcome: "usageLimitReached",
        usageLimit: { kind: "adapted_resources_month", retryAt: anHourFromNow() },
      });
      const { props } = renderDialog();

      await userEvent.click(
        await screen.findByRole("button", { name: "Back to lesson" }),
      );

      expect(props.onClose).toHaveBeenCalledOnce();
      expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce();
    });

    it("says the adaptations are used when another request took the last one", async () => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce(asking).mockResolvedValueOnce({
        allowance: limitedAllowance(0),
        outcome: "usageLimitReached",
        usageLimit: { kind: "adapted_resources_month", retryAt: anHourFromNow() },
      });
      renderDialog();

      await userEvent.click(
        await screen.findByRole("button", { name: "Continue adapting" }),
      );

      expect(
        await screen.findByRole("heading", {
          name: "You've adapted 3 resources this month",
        }),
      ).toBeVisible();
    });

    it("keeps a confirmed replacement through a lost response", async () => {
      openWorksheetScaffoldingMock
        .mockResolvedValueOnce(resumable)
        .mockResolvedValueOnce(asking)
        .mockRejectedValueOnce(new Error("response lost"));
      renderDialog();

      await userEvent.click(
        await screen.findByRole("button", { name: "Start from the original" }),
      );
      await userEvent.click(
        await screen.findByRole("button", { name: "Continue adapting" }),
      );
      const fallback = await screen.findByTestId(
        "resource-adapter-worksheet-scaffolding-error",
      );
      await userEvent.click(
        within(fallback).getByRole("button", { name: "Try again" }),
      );

      await screen.findByRole("article", { name: "Adding fractions worksheet" });
      const [, asked, confirmed, retried] = openCalls();
      expect(asked).toMatchObject({ spendConfirmed: false });
      expect(confirmed).toMatchObject({
        replacing: asked?.replacing,
        spendConfirmed: true,
      });
      expect(retried).toMatchObject({
        replacing: asked?.replacing,
        spendConfirmed: true,
      });
    });

    it("does not carry a confirmation over to another lesson", async () => {
      openWorksheetScaffoldingMock
        .mockResolvedValueOnce(asking)
        .mockRejectedValueOnce(new Error("response lost"))
        .mockResolvedValueOnce(asking);
      const { rerender } = renderDialog();

      await userEvent.click(
        await screen.findByRole("button", { name: "Continue adapting" }),
      );
      await screen.findByTestId("resource-adapter-worksheet-scaffolding-error");
      rerender({ lesson: { ...lesson, lessonSlug: "another-lesson" } });

      await waitFor(() =>
        expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(3),
      );
      expect(openCalls()[2]).toMatchObject({
        lesson: { lessonSlug: "another-lesson" },
        spendConfirmed: false,
      });
    });

    it("lets a teacher carry on without asking", async () => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce(resumable);
      getWorksheetScaffoldingMock.mockResolvedValueOnce(readyState());
      renderDialog();

      await userEvent.click(await screen.findByRole("button", { name: "Carry on" }));

      await screen.findByRole("article", { name: "Adding fractions worksheet" });
      expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce();
    });
  });

  it("reuses the replacement request after a lost response", async () => {
    const error = new Error("response lost");
    openWorksheetScaffoldingMock
      .mockResolvedValueOnce({
        allowance: fullAccess,
        outcome: "resumable",
        resumable: {
          adaptationId: "adaptation-9",
          pendingScaffoldCount: 0,
          scaffoldCount: 1,
          updatedAt: "2026-02-03T09:00:00.000Z",
        },
      })
      .mockRejectedValueOnce(error);
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Start from the original" }),
    );
    const fallback = await screen.findByTestId(
      "resource-adapter-worksheet-scaffolding-error",
    );
    const firstReplacement = openWorksheetScaffoldingMock.mock.calls[1]?.[0].replacing;
    await userEvent.click(within(fallback).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(3));
    expect(openWorksheetScaffoldingMock.mock.calls[2]?.[0].replacing).toEqual(
      firstReplacement,
    );
  });

  it("replaces the failed adaptation when the teacher restarts", async () => {
    const resumable = {
      allowance: fullAccess,
      outcome: "resumable",
      resumable: {
        adaptationId: "adaptation-9",
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    } as const;
    const failed = opened(
      readyState({
        adaptationId: "adaptation-10",
        job: {
          failureMessage: null,
          id: "job-1",
          kind: "suggestions.generate",
          status: "failed",
        },
      }),
    );
    openWorksheetScaffoldingMock
      .mockResolvedValueOnce(resumable)
      .mockResolvedValueOnce(failed);
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Start from the original" }),
    );
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Start again" }));

    await waitFor(() => expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(3));
    expect(openWorksheetScaffoldingMock.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        replacing: {
          adaptationId: "adaptation-10",
          requestId: expect.any(String),
        },
      }),
    );
  });

  it("keeps the rationale collapsed until the teacher asks for it", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    expect(await screen.findByText("Suggested by Aila")).toBeVisible();
    const disclosure = screen.getByRole("button", {
      name: "How this can support your pupils",
    });
    const reason = screen.getByText(
      "This question depends on recalling several topic words.",
    );
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(reason).not.toBeVisible();

    await userEvent.click(disclosure);

    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(reason).toBeVisible();
  });

  it("names the pending and added scaffolds beside their tags", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithPendingReviewBesideAccepted,
        scaffoldNames: {
          "contribution-0": "Sentence starters",
          "contribution-1": "Vocabulary bank",
        },
      }),
    );
    renderDialog();

    const pending = await screen.findByText("Vocabulary bank");
    const added = screen.getByText("Sentence starters");
    expect(within(pending.parentElement!).getByText("Suggested by Aila")).toBeVisible();
    expect(within(added.parentElement!).getByText("Added to worksheet")).toBeVisible();
  });

  it("offers undo, retry and accept on the pending scaffold", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    await screen.findByText("Suggested by Aila");

    expect(screen.getByRole("button", { name: "Undo" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Try another" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add to worksheet" })).toBeVisible();
  });

  it("accepts the pending scaffold and moves focus to it", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add to worksheet" }),
    );

    expect(acceptReviewMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      attemptId: "attempt-1",
      getToken: expect.any(Function),
    });
    const remove = await screen.findByRole("button", { name: "Remove scaffold" });
    expect(remove).toBeEnabled();
    expect(screen.getByText("denominator")).toBeVisible();
    expect(screen.queryByText("Suggested by Aila")).not.toBeInTheDocument();
    expect(remove.closest("[tabindex='-1']")).toHaveFocus();
  });

  it("asks for another version of the pending scaffold and reports the run", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    await userEvent.click(await screen.findByRole("button", { name: "Try another" }));

    expect(retryTransformationMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      attemptId: "attempt-1",
      getToken: expect.any(Function),
      requestId: expect.any(String),
    });
    expect(await screen.findByText("Trying scaffold again")).toBeVisible();
    expect(screen.getByText("Working on it…")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Add to worksheet" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Worksheet status" })).toHaveTextContent(
      "Trying scaffold again. Creating another version of this scaffold.",
    );
  });

  it.each([
    ["succeeds", "succeeded", null],
    ["fails", "failed", "The retry failed."],
  ] as const)(
    "returns focus to the review controls when a retry %s",
    async (_outcome, status, failureMessage) => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce(
        opened(readyWithPendingReview),
      );
      getWorksheetScaffoldingMock.mockResolvedValue({
        ...readyWithPendingReview,
        job: {
          failureMessage,
          id: "retry-job-1",
          kind: "transformations.retry",
          status,
        },
      });
      renderDialog();

      await userEvent.click(await screen.findByRole("button", { name: "Try another" }));
      expect(await screen.findByText("Working on it…")).toBeVisible();

      const retry = await screen.findByRole("button", { name: "Try another" });
      await waitFor(() => expect(retry.closest("[tabindex='-1']")).toHaveFocus());
    },
  );

  it("leaves focus where the teacher moved it while a retry ran", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    const pending = deferred<WorksheetScaffoldingState>();
    getWorksheetScaffoldingMock.mockReturnValueOnce(pending.promise);
    renderDialog();

    await userEvent.click(await screen.findByRole("button", { name: "Try another" }));
    await waitFor(() => expect(getWorksheetScaffoldingMock).toHaveBeenCalled());
    await openMoreOptions();
    const trigger = screen.getByRole("button", { name: "More options" });
    await waitFor(() => expect(trigger).toHaveFocus());
    await act(async () => {
      pending.resolve({
        ...readyWithPendingReview,
        job: {
          failureMessage: null,
          id: "retry-job-1",
          kind: "transformations.retry",
          status: "succeeded",
        },
      });
    });

    await screen.findByRole("button", { name: "Try another" });
    expect(trigger).toHaveFocus();
  });

  it("brings More options back once the failure behind a confirmation clears", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithPendingReview,
        job: {
          failureMessage: "The retry failed.",
          id: "retry-job-1",
          kind: "transformations.retry",
          status: "failed",
        },
      }),
    );
    acceptReviewMock.mockResolvedValueOnce(readyWithAcceptedScaffold);
    renderDialog();

    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Start again" }));
    expect(screen.getByRole("group", { name: "Start again?" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Add to worksheet" }));

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(
      screen.queryByRole("group", { name: "Start again?" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More options" })).toBeVisible();
  });

  it("keeps local review actions available after a retry fails", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithPendingReview,
        job: {
          failureMessage: "The retry failed.",
          id: "retry-job-1",
          kind: "transformations.retry",
          status: "failed",
        },
      }),
    );
    renderDialog();

    expect(
      await screen.findByText(
        "You can try another version, add this one to the worksheet, undo it, or start again.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Try another" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Add to worksheet" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  it("does not offer to remove other scaffolds while a review is pending", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithPendingReviewBesideAccepted),
    );
    renderDialog();

    await screen.findByRole("button", { name: "Add to worksheet" });

    expect(screen.getByRole("button", { name: "Remove scaffold" })).toBeDisabled();
  });

  it("restores the previous suggestions when the scaffold is undone", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));

    expect(undoReviewMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      attemptId: "attempt-1",
      getToken: expect.any(Function),
    });
    expect(
      await screen.findByRole("button", { name: "Add a word bank" }),
    ).toBeVisible();
    expect(screen.queryByText("Suggested by Aila")).not.toBeInTheDocument();
  });

  it("removes an accepted scaffold through its contribution control", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithAcceptedScaffold),
    );
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Remove scaffold" }),
    );

    expect(removeContributionMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      contributionId: "contribution-1",
      getToken: expect.any(Function),
    });
    expect(await screen.findByText("Removing scaffold")).toBeVisible();
  });

  it("moves focus to local progress when the chosen suggestion disappears", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );

    const marker = await screen.findByText("Working on it…");
    const focusTarget = marker.closest("[tabindex]");
    expect(focusTarget).not.toBeNull();
    expect(focusTarget).toHaveFocus();
  });

  it("announces a background application job that has no local progress marker", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: {
            failureMessage: null,
            id: "job-1",
            kind: "suggestions.apply",
            status: "running",
          },
        }),
      ),
    );
    renderDialog();

    await screen.findByRole("article", { name: "Adding fractions worksheet" });
    expect(screen.getByText("Applying scaffold")).toBeVisible();
    expect(screen.getByRole("status", { name: "Worksheet status" })).toHaveTextContent(
      "Applying scaffold. Updating the worksheet with your chosen scaffold.",
    );
  });

  it("ignores an apply response after the lesson changes", async () => {
    const pending = deferred<WorksheetScaffoldingState>();
    const nextDocument = {
      ...sourceDocument,
      id: "oak:worksheet:multiplying-fractions:pupil",
      metadata: { title: "Multiplying fractions worksheet" },
    };
    openWorksheetScaffoldingMock
      .mockResolvedValueOnce(opened(readyWithSuggestion))
      .mockResolvedValueOnce(
        opened(readyState({ adaptationId: "adaptation-2", document: nextDocument })),
      );
    applySuggestionMock.mockReturnValueOnce(pending.promise);
    const { rerender } = renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );
    rerender({
      lesson: {
        ...lesson,
        lessonSlug: "multiplying-fractions",
        title: "Multiplying fractions",
      },
    });
    expect(
      await screen.findByRole("article", { name: "Multiplying fractions worksheet" }),
    ).toBeVisible();

    pending.resolve(readyWithSuggestion);
    await waitFor(() =>
      expect(
        screen.getByRole("article", { name: "Multiplying fractions worksheet" }),
      ).toBeVisible(),
    );
  });

  it("ignores a resume response after the lesson changes", async () => {
    const pending = deferred<WorksheetScaffoldingState>();
    openWorksheetScaffoldingMock.mockResolvedValueOnce({
      allowance: fullAccess,
      outcome: "resumable",
      resumable: {
        adaptationId: "adaptation-9",
        pendingScaffoldCount: 0,
        scaffoldCount: 1,
        updatedAt: "2026-02-03T09:00:00.000Z",
      },
    });
    getWorksheetScaffoldingMock.mockReturnValueOnce(pending.promise);
    const { rerender } = renderDialog();

    await userEvent.click(await screen.findByRole("button", { name: "Carry on" }));
    rerender({
      lesson: {
        ...lesson,
        lessonSlug: "multiplying-fractions",
        title: "Multiplying fractions",
      },
    });
    await waitFor(() => expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(2));

    pending.resolve(readyWithSuggestion);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Add a word bank" })).toBeNull(),
    );
  });

  it("replaces the worksheet with a loading screen while suggestions are generated", async () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.99).mockReturnValue(0);
    const generating = readyState({ job: { ...generatedJob, status: "queued" } });
    const pending = deferred<WorksheetScaffoldingState>();
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(generating));
    getWorksheetScaffoldingMock
      .mockResolvedValueOnce({
        ...generating,
        job: { ...generatedJob, status: "running" },
      })
      .mockReturnValueOnce(pending.promise);
    renderDialog();

    const heading = await screen.findByRole("heading", {
      name: "Preparing your scaffolds…",
    });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByRole("status", { name: "Worksheet status" })).toHaveTextContent(
      /^Preparing your scaffolds…$/,
    );
    expect(screen.getByTestId("placeholder-scaffold-illustration")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Download worksheet" }),
    ).not.toBeInTheDocument();

    await waitFor(() => expect(getWorksheetScaffoldingMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText(SCAFFOLD_TIPS[4])).toBeVisible();
    expect(heading).toHaveFocus();

    pending.resolve(readyWithSuggestion);
    expect(
      await screen.findByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.getByTestId("worksheet-scaffolding-summary")).toHaveFocus(),
    );
  });

  it("moves focus to the failure when suggestions cannot be generated", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: { ...generatedJob, status: "running" } })),
    );
    getWorksheetScaffoldingMock.mockResolvedValueOnce(
      readyState({
        job: { ...generatedJob, failureMessage: "failed", status: "failed" },
      }),
    );
    renderDialog();

    await screen.findByRole("heading", { name: "Preparing your scaffolds…" });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't find scaffolds");
  });

  it("moves focus to the error when checking on suggestions fails", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: { ...generatedJob, status: "running" } })),
    );
    getWorksheetScaffoldingMock.mockRejectedValueOnce(new Error("poll failed"));
    renderDialog();

    await screen.findByRole("heading", { name: "Preparing your scaffolds…" });
    await waitFor(() =>
      expect(
        screen.getByTestId("resource-adapter-worksheet-scaffolding-error"),
      ).toHaveFocus(),
    );
  });

  it("keeps the worksheet on screen while finding subsequent suggestions", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    applySuggestionMock.mockResolvedValueOnce(
      readyState({ job: { ...generatedJob, id: "job-2", status: "running" } }),
    );
    getWorksheetScaffoldingMock.mockReturnValueOnce(
      deferred<WorksheetScaffoldingState>().promise,
    );
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );

    await waitFor(() =>
      expect(
        screen.getByRole("status", { name: "Worksheet status" }),
      ).toHaveTextContent("Preparing your scaffolds…"),
    );
    expect(
      screen.getByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Preparing your scaffolds…" }),
    ).not.toBeInTheDocument();
  });

  it("politely explains when a successful run finds no useful scaffolds", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: {
            failureMessage: null,
            id: "job-1",
            kind: "suggestions.generate",
            status: "succeeded",
          },
        }),
      ),
    );
    renderDialog();

    expect(await screen.findByText("No scaffolds suggested")).toBeVisible();
    expect(screen.getByRole("status", { name: "Worksheet status" })).toHaveTextContent(
      "It may already give pupils the support they need.",
    );
  });

  it("still offers fresh suggestions when a run finds no useful scaffolds", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: {
            failureMessage: null,
            id: "job-1",
            kind: "suggestions.generate",
            status: "succeeded",
          },
        }),
      ),
    );
    renderDialog();

    await chooseMoreOption(REFRESH_SUGGESTIONS);

    expect(retrySuggestionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: expect.any(String) }),
    );
  });

  it("shows a helpful error banner when scaffold generation fails", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: {
            failureMessage: "The background job failed while executing.",
            id: "job-1",
            kind: "suggestions.generate",
            status: "failed",
          },
        }),
      ),
    );
    renderDialog();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn't find scaffolds");
    expect(alert).not.toHaveTextContent("background job");
    expect(alert).toHaveTextContent("Start again to reopen the original worksheet.");
    expect(
      within(alert).queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
    await userEvent.click(within(alert).getByRole("button", { name: "Start again" }));
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(2);
  });

  it("keeps a failed suggestion run's Try again closed while model work is refused", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithAcceptedScaffold,
        job: { ...generatedJob, status: "failed" },
        modelWorkBlocked: { kind: "model_jobs_24h", retryAt: anHourFromNow() },
      }),
    );
    renderDialog();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeDisabled();
    expect(within(alert).getByRole("button", { name: "Start again" })).toBeEnabled();
  });

  it("keeps accepted scaffolds when a failed suggestion run is tried again", async () => {
    const retryJob = {
      failureMessage: null,
      id: "suggestion-retry-job-1",
      kind: "suggestions.generate",
      status: "queued",
    } as const;
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithAcceptedScaffold,
        job: {
          failureMessage: null,
          id: "job-1",
          kind: "suggestions.generate",
          status: "failed",
        },
      }),
    );
    retrySuggestionsMock.mockResolvedValueOnce({
      ...readyWithAcceptedScaffold,
      job: retryJob,
    });
    getWorksheetScaffoldingMock.mockResolvedValue({
      ...readyWithAcceptedScaffold,
      job: { ...retryJob, status: "succeeded" },
      suggestions: [wordBankSuggestion],
    });
    renderDialog();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Try again to keep the scaffolds you have added, or start again to reopen the original worksheet.",
    );
    expect(
      screen.queryByRole("button", { name: "More options" }),
    ).not.toBeInTheDocument();

    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(retrySuggestionsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        adaptationId: "adaptation-1",
        requestId: expect.any(String),
      }),
    );
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("button", { name: "Add a word bank" }),
    ).toBeVisible();
    expect(screen.getByText("denominator")).toBeVisible();
  });

  it("reports a document failure and lets the teacher retry", async () => {
    const error = new Error("source unavailable");
    const onError = vi.fn();
    openWorksheetScaffoldingMock.mockRejectedValueOnce(error);
    renderDialog({ onError });

    const fallback = await screen.findByTestId(
      "resource-adapter-worksheet-scaffolding-error",
    );
    expect(fallback).toHaveAttribute("role", "alert");
    expect(onError).toHaveBeenCalledWith(error, { componentStack: null });

    await userEvent.click(within(fallback).getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("article", { name: "Adding fractions worksheet" }),
    ).toBeVisible();
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledTimes(2);
  });

  it("does not load a document while closed and loads it on opening", async () => {
    const { rerender } = renderDialog({ isOpen: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(openWorksheetScaffoldingMock).not.toHaveBeenCalled();

    rerender({ isOpen: true });
    await waitFor(() => expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce());
  });

  it("does not reload when the host rebuilds the lesson and token props", async () => {
    const { rerender } = renderDialog();

    await waitFor(() => expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce());
    rerender({ lesson: { ...lesson }, getToken: async () => "clerk-token" });

    await expect(
      screen.findByRole("article", { name: "Adding fractions worksheet" }),
    ).resolves.toBeVisible();
    expect(openWorksheetScaffoldingMock).toHaveBeenCalledOnce();
  });
});

async function downloadScaffoldedWorksheet() {
  await userEvent.click(
    await screen.findByRole("button", { name: "Download worksheet" }),
  );
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Scaffolded_worksheet.docx" }),
  );
}

async function scaffoldedDownloadOffered() {
  await userEvent.click(screen.getByRole("button", { name: "Download worksheet" }));
  const offered =
    screen.queryByRole("menuitem", { name: "Scaffolded_worksheet.docx" }) !== null;
  await userEvent.keyboard("{Escape}");
  return offered;
}

it.each(["available", "review", "busy"] as const)(
  "keeps refresh feedback after the download component remounts with %s availability",
  async (downloadAvailability) => {
    openWorksheetScaffoldingMock.mockResolvedValue(
      opened({ ...readyWithAcceptedScaffold, downloadAvailability: "available" }),
    );
    getWorksheetScaffoldingMock.mockResolvedValue({
      ...readyWithAcceptedScaffold,
      resourceDocumentId: "22222222-2222-4222-8222-222222222222",
      downloadAvailability,
    });
    vi.mocked(prepareWorksheetExport).mockRejectedValueOnce(
      new ResourceAdapterApiError("stale", 409),
    );
    const onError = vi.fn();
    renderDialog({ onError });
    await downloadScaffoldedWorksheet();
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Download status" })).toHaveTextContent(
        "Worksheet refreshed.",
      ),
    );
    expect(onError).not.toHaveBeenCalled();
    expect(await scaffoldedDownloadOffered()).toBe(
      downloadAvailability === "available",
    );
  },
);

it("downloads the accepted worksheet while its new suggestions are prepared", async () => {
  openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
  const accepted = {
    ...readyWithAcceptedScaffold,
    downloadAvailability: "available" as const,
    job: { ...generatedJob, status: "running" as const },
  };
  acceptReviewMock.mockResolvedValueOnce(accepted);
  getWorksheetScaffoldingMock.mockResolvedValue({ ...accepted, job: generatedJob });
  vi.mocked(prepareWorksheetExport).mockRejectedValueOnce(
    new Error("preparation test stop"),
  );
  renderDialog();
  await userEvent.click(
    await screen.findByRole("button", { name: "Add to worksheet" }),
  );

  await screen.findByRole("button", { name: "Download worksheet" });
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Preparing your scaffolds…" }),
    ).toBeNull(),
  );
  await downloadScaffoldedWorksheet();
  expect(prepareWorksheetExport).toHaveBeenCalledWith(
    expect.objectContaining({ resourceDocumentId: accepted.resourceDocumentId }),
  );
});

it.each(["resolve", "reject"] as const)(
  "ignores a late download refresh that %ss after a newer removal",
  async (outcome) => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          document: documentWithTwoScaffolds,
          downloadAvailability: "available",
        }),
      ),
    );
    const pending = Promise.withResolvers<WorksheetScaffoldingState>();
    getWorksheetScaffoldingMock.mockReturnValueOnce(pending.promise);
    vi.mocked(prepareWorksheetExport).mockRejectedValueOnce(
      new ResourceAdapterApiError("stale", 409),
    );
    removeContributionMock.mockResolvedValueOnce(
      readyState({
        document: {
          ...sourceDocument,
          content: [
            ...sourceDocument.content,
            ...documentWithTwoScaffolds.content.filter(
              (node) => node.id === "earlier-support",
            ),
          ],
        },
        resourceDocumentId: "22222222-2222-4222-8222-222222222222",
        downloadAvailability: "available",
      }),
    );
    const onError = vi.fn();
    renderDialog({ onError });
    await downloadScaffoldedWorksheet();
    await waitFor(() => expect(getWorksheetScaffoldingMock).toHaveBeenCalled());
    const [removeWordBank] = screen.getAllByRole("button", { name: "Remove scaffold" });
    await userEvent.click(removeWordBank!);
    await waitFor(() =>
      expect(screen.queryByText("denominator")).not.toBeInTheDocument(),
    );
    await act(async () => {
      if (outcome === "resolve") pending.resolve(readyWithAcceptedScaffold);
      else pending.reject(new Error("old refresh failed"));
    });
    expect(screen.queryByText("Added support")).not.toBeInTheDocument();
    expect(await scaffoldedDownloadOffered()).toBe(true);
    expect(screen.queryByText("denominator")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download worksheet" })).toBeEnabled();
    expect(onError).not.toHaveBeenCalled();
  },
);

it("tells the teacher when refreshing a changed worksheet fails", async () => {
  openWorksheetScaffoldingMock.mockResolvedValueOnce(
    opened({ ...readyWithAcceptedScaffold, downloadAvailability: "available" }),
  );
  getWorksheetScaffoldingMock.mockRejectedValueOnce(new Error("refresh failed"));
  vi.mocked(prepareWorksheetExport).mockRejectedValueOnce(
    new ResourceAdapterApiError("stale", 409),
  );
  renderDialog();

  await downloadScaffoldedWorksheet();

  await waitFor(() =>
    expect(screen.getByRole("status", { name: "Download status" })).toHaveTextContent(
      "We couldn’t refresh the worksheet.",
    ),
  );
});

describe("moderation results", () => {
  const withheld = {
    attemptId: "attempt-withheld",
    kind: "scaffold-add-sentence-starters",
    moderationCategories: ["t/encourages-violence-harm-others"],
    safetyResult: "toxic",
    targetBlockId: "question-1",
  } as const;

  const readyWithWithheld = readyState({
    job: generatedJob,
    suggestions: [
      {
        id: "suggestion-2",
        kind: "scaffold-add-recall-questions",
        label: "Add recall questions",
        params: {},
        reason: "A short recall prompt would help pupils retrieve prior knowledge.",
        targetBlockId: "question-1",
      },
    ],
    withheld,
  });

  const withheldNoticeTitle = "We can't show this scaffold";
  async function findWithheldNotice() {
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(withheldNoticeTitle);
    return notice;
  }

  it("shows content guidance on a pending scaffold until it is accepted", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithPendingReview,
        pendingReview: {
          ...readyWithPendingReview.pendingReview!,
          contentGuidance: [
            {
              category: "p/practical-activities",
              label: "Practical equipment and activities",
            },
            { category: "p/outdoor-learning", label: "Outdoor learning" },
          ],
        },
      }),
    );
    renderDialog();

    const leadIn = await screen.findByText("Guidance required:");
    expect(leadIn).toBeVisible();
    expect(leadIn.parentElement).toHaveTextContent(
      /^Guidance required: This content may require additional consideration before delivery\.$/,
    );

    await userEvent.click(screen.getByRole("button", { name: "Add to worksheet" }));

    await waitFor(() =>
      expect(screen.queryByText("Guidance required:")).not.toBeInTheDocument(),
    );
  });

  it("shows no guidance for a scaffold that needs none", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    renderDialog();

    await screen.findByRole("button", { name: "Add to worksheet" });
    expect(screen.queryByText("Guidance required:")).not.toBeInTheDocument();
  });

  it.each([
    [
      "toxic",
      "This content may not be suitable for use in the classroom. Choose another suggestion, or try again.",
    ],
    [
      "highly-sensitive",
      "This content may cover a highly sensitive topic. Choose another suggestion, or try again.",
    ],
  ] as const)(
    "apologises for a %s scaffold at its question, beside the other suggestions",
    async (safetyResult, reason) => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce(
        opened({ ...readyWithWithheld, withheld: { ...withheld, safetyResult } }),
      );
      renderDialog();

      const notice = await findWithheldNotice();
      expect(notice).toBeVisible();
      expect(notice).toHaveTextContent(reason);
      expect(
        screen.queryByRole("heading", { name: withheldNoticeTitle }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Add recall questions" }),
      ).toBeVisible();
      expect(
        screen.queryByText("No scaffolds suggested", { exact: false }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Suggested by Aila")).not.toBeInTheDocument();
      expect(screen.queryByText("Added support")).not.toBeInTheDocument();
    },
  );

  it("tries a withheld scaffold again", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithWithheld));
    renderDialog();

    const notice = await findWithheldNotice();
    await userEvent.click(within(notice).getByRole("button", { name: "Try again" }));

    expect(retryTransformationMock).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      apiBaseUrl,
      attemptId: "attempt-withheld",
      getToken: expect.any(Function),
      requestId: expect.any(String),
    });
  });

  it("reports the withheld scaffold once", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithWithheld));
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });

    await findWithheldNotice();

    expect(
      onAnalyticsEvent.mock.calls
        .map(([event]) => event)
        .filter(({ name }) => name === "Scaffold Withheld"),
    ).toEqual([
      {
        name: "Scaffold Withheld",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        componentType: "resource_adapter_dialog",
        adaptationId: "adaptation-1",
        attemptId: "attempt-withheld",
        transformationKind: "scaffold-add-sentence-starters",
        safetyResult: "toxic",
        moderationCategories: ["t/encourages-violence-harm-others"],
      },
    ]);
  });

  it("keeps the earlier version under review when its retry is withheld", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({ ...readyWithPendingReview, withheld }),
    );
    renderDialog();

    const notice = await findWithheldNotice();
    expect(notice).toHaveTextContent("Your earlier version is still here");
    expect(
      within(notice).queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try another" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Add to worksheet" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  it("announces the apology when it replaces the teacher's own application", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    applySuggestionMock.mockResolvedValueOnce(
      readyState({
        ...readyWithSuggestion,
        job: {
          failureMessage: null,
          id: "job-2",
          kind: "suggestions.apply",
          status: "running",
        },
      }),
    );
    getWorksheetScaffoldingMock.mockResolvedValueOnce(readyWithWithheld);
    renderDialog();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );

    await findWithheldNotice();
  });

  it("offers to try a failed application again", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          job: {
            attemptId: "attempt-failed",
            failureMessage: "The background job failed while executing.",
            id: "job-1",
            kind: "suggestions.apply",
            status: "failed",
          },
        }),
      ),
    );
    renderDialog();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We can't show this scaffold");
    expect(alert).toHaveTextContent(
      "Something went wrong. Try again, or start again from your original worksheet.",
    );
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(retryTransformationMock).toHaveBeenCalledWith(
      expect.objectContaining({ attemptId: "attempt-failed" }),
    );
  });
});

describe("analytics", () => {
  const generatingJob = {
    failureMessage: null,
    id: "job-1",
    kind: "suggestions.generate",
    status: "running",
  } as const;

  function renderTracked() {
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });
    return onAnalyticsEvent;
  }

  function lastEvent(onAnalyticsEvent: ReturnType<typeof vi.fn>) {
    return onAnalyticsEvent.mock.lastCall?.[0];
  }

  it("reports a new adaptation, then the suggestions its generation offered", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: generatingJob })),
    );
    getWorksheetScaffoldingMock.mockResolvedValue(readyWithGroupedSuggestions);
    const onAnalyticsEvent = renderTracked();

    await screen.findByRole("group", { name: "Suggested scaffolds" });

    expect(onAnalyticsEvent.mock.calls.map(([event]) => event)).toEqual([
      {
        adaptationId: "adaptation-1",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        name: "Adaptation Started",
        componentType: "resource_adapter_dialog",
        accessTier: "full",
        startMode: "new",
      },
      {
        name: "Suggestions Displayed",
        componentType: "resource_adapter_dialog",
        adaptationId: "adaptation-1",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        jobId: "job-1",
        suggestionCount: 2,
        transformationKinds: [
          "scaffold-add-recall-questions",
          "scaffold-add-word-bank",
        ],
      },
    ]);
  });

  it("reports a generation that offered nothing", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: generatingJob })),
    );
    getWorksheetScaffoldingMock.mockResolvedValue(readyState({ job: generatedJob }));
    const onAnalyticsEvent = renderTracked();

    await screen.findByText("No scaffolds suggested");

    expect(lastEvent(onAnalyticsEvent)).toMatchObject({
      name: "Suggestions Displayed",
      componentType: "resource_adapter_dialog",
      suggestionCount: 0,
      transformationKinds: [],
    });
  });

  it("reports a reopened adaptation", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce({
      allowance: fullAccess,
      outcome: "reopened",
      state: readyWithSuggestion,
    });
    const onAnalyticsEvent = renderTracked();

    await screen.findByRole("group", { name: "Suggested scaffolds" });

    expect(onAnalyticsEvent.mock.calls[0]?.[0]).toMatchObject({
      name: "Adaptation Started",
      startMode: "reopened",
    });
  });

  it("reports the allowance a limited teacher was shown, then their tier", async () => {
    openWorksheetScaffoldingMock
      .mockResolvedValueOnce({
        allowance: limitedAllowance(2),
        outcome: "needsSpendConfirmation",
      })
      .mockResolvedValueOnce(
        opened(readyState({ job: generatingJob }), limitedAllowance(1)),
      );
    getWorksheetScaffoldingMock.mockResolvedValue(readyWithGroupedSuggestions);
    const onAnalyticsEvent = renderTracked();

    await userEvent.click(
      await screen.findByRole("button", { name: "Continue adapting" }),
    );
    await screen.findByRole("group", { name: "Suggested scaffolds" });

    expect(onAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Adaptation Started", accessTier: "limited" }),
    );
    expect(
      onAnalyticsEvent.mock.calls
        .map(([event]) => event)
        .filter(({ name }) => name === "Monthly Allowance Displayed"),
    ).toEqual([
      {
        name: "Monthly Allowance Displayed",
        componentType: "resource_adapter_dialog",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        allowanceLimit: 3,
        allowanceRemaining: 2,
      },
    ]);
  });

  it("reports the monthly limit refusing a new adaptation, and leaving", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce({
      allowance: limitedAllowance(0),
      outcome: "usageLimitReached",
      usageLimit: { kind: "adapted_resources_month", retryAt: anHourFromNow() },
    });
    const onAnalyticsEvent = renderTracked();

    await userEvent.click(
      await screen.findByRole("button", { name: "Back to lesson" }),
    );

    expect(onAnalyticsEvent.mock.calls.map(([event]) => event)).toEqual([
      {
        name: "Monthly Allowance Displayed",
        componentType: "resource_adapter_dialog",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        allowanceLimit: 3,
        allowanceRemaining: 0,
      },
      {
        name: "Usage Limit Reached",
        componentType: "resource_adapter_dialog",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        limitKind: "adapted_resources_month",
        requestAction: "open",
      },
      {
        name: "Resource Adapter Closed",
        componentType: "resource_adapter_dialog",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
      },
    ]);
  });

  it("reports the model work limit refusing the opening request", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          modelWorkBlocked: { kind: "model_jobs_24h", retryAt: anHourFromNow() },
        }),
      ),
    );
    const onAnalyticsEvent = renderTracked();

    await screen.findByText("You've reached your fair usage limit");

    expect(lastEvent(onAnalyticsEvent)).toEqual({
      name: "Usage Limit Reached",
      componentType: "resource_adapter_dialog",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      adaptationId: "adaptation-1",
      limitKind: "model_jobs_24h",
      requestAction: "open",
    });
  });

  it("says what a refused regeneration was retrying", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    retrySuggestionsMock.mockResolvedValueOnce({
      ...readyWithSuggestion,
      modelWorkBlocked: { kind: "model_jobs_24h", retryAt: anHourFromNow() },
    });
    const onAnalyticsEvent = renderTracked();

    await chooseMoreOption(REFRESH_SUGGESTIONS);

    await waitFor(() =>
      expect(lastEvent(onAnalyticsEvent)).toEqual({
        name: "Usage Limit Reached",
        componentType: "resource_adapter_dialog",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        adaptationId: "adaptation-1",
        limitKind: "model_jobs_24h",
        requestAction: "retry",
        retryTarget: "suggestions",
      }),
    );
  });

  it("reports suggestions already generated in the opening response", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    const onAnalyticsEvent = renderTracked();

    await screen.findByRole("group", { name: "Suggested scaffolds" });

    expect(onAnalyticsEvent.mock.calls.map(([event]) => event.name)).toEqual([
      "Adaptation Started",
      "Suggestions Displayed",
    ]);
  });

  it("says what a failed regeneration was retrying", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    retrySuggestionsMock.mockRejectedValueOnce(new Error("regeneration failed"));
    const onAnalyticsEvent = renderTracked();

    await chooseMoreOption(REFRESH_SUGGESTIONS);

    await waitFor(() =>
      expect(onAnalyticsEvent).toHaveBeenCalledWith({
        adaptationId: "adaptation-1",
        capabilityId: "worksheetScaffolding",
        name: "Adaptation Request Failed",
        componentType: "resource_adapter_dialog",
        packageVersion: expect.any(String),
        requestAction: "retry",
        retryTarget: "suggestions",
      }),
    );
  });

  it("says what a failed transformation retry was retrying", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    retryTransformationMock.mockRejectedValueOnce(new Error("retry failed"));
    const onAnalyticsEvent = renderTracked();

    await userEvent.click(await screen.findByRole("button", { name: "Try another" }));

    await waitFor(() =>
      expect(onAnalyticsEvent).toHaveBeenCalledWith({
        adaptationId: "adaptation-1",
        capabilityId: "worksheetScaffolding",
        name: "Adaptation Request Failed",
        componentType: "resource_adapter_dialog",
        packageVersion: expect.any(String),
        requestAction: "retry",
        retryTarget: "transformation",
      }),
    );
  });

  it("reports a failed poll as its own request action", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: generatingJob })),
    );
    getWorksheetScaffoldingMock.mockRejectedValue(new Error("poll failed"));
    const onAnalyticsEvent = renderTracked();

    await screen.findByTestId("resource-adapter-worksheet-scaffolding-error");

    expect(lastEvent(onAnalyticsEvent)).toEqual({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      name: "Adaptation Request Failed",
      componentType: "resource_adapter_dialog",
      packageVersion: expect.any(String),
      requestAction: "poll",
    });
  });

  it("reports a step it watched fail", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: generatingJob })),
    );
    getWorksheetScaffoldingMock.mockResolvedValue(
      readyState({
        job: {
          ...generatingJob,
          failureMessage: "The model timed out.",
          status: "failed",
        },
      }),
    );
    const onAnalyticsEvent = renderTracked();

    await screen.findByRole("alert");

    expect(lastEvent(onAnalyticsEvent)).toEqual({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      jobKind: "suggestions.generate",
      jobId: "job-1",
      name: "Adaptation Step Failed",
      componentType: "resource_adapter_dialog",
    });
  });

  it("reports the transformation a teacher runs", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    const onAnalyticsEvent = renderTracked();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      componentType: "suggestion_button",
      name: "Transformation Requested",
      supportLevel: "low",
      transformationKind: "scaffold-add-word-bank",
    });
  });

  it("reports the support level the teacher chose", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    const onAnalyticsEvent = renderTracked();

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank with definitions" }),
    );

    expect(onAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Transformation Requested",
        supportLevel: "mid",
      }),
    );
  });

  it.each([
    ["Add to worksheet", "accept_button", "accept"],
    ["Try another", "retry_button", "retry"],
    ["Undo", "undo_button", "undo"],
  ] as const)(
    "reports %s on a pending scaffold",
    async (button, componentType, reviewAction) => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce(
        opened(readyWithPendingReview),
      );
      const onAnalyticsEvent = renderTracked();

      await userEvent.click(await screen.findByRole("button", { name: button }));

      expect(onAnalyticsEvent).toHaveBeenCalledWith({
        adaptationId: "adaptation-1",
        capabilityId: "worksheetScaffolding",
        packageVersion: expect.any(String),
        componentType,
        name: "Transformation Review Requested",
        reviewAction,
        supportLevel: "low",
        transformationKind: "scaffold-add-word-bank",
      });
    },
  );

  it("reports the suggestions a teacher dismisses", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithGroupedSuggestions),
    );
    const onAnalyticsEvent = renderTracked();

    await userEvent.click(await screen.findByRole("button", { name: "Not needed" }));

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      componentType: "no_scaffold_required_button",
      name: "Suggestion Dismissal Requested",
      transformationKinds: ["scaffold-add-recall-questions", "scaffold-add-word-bank"],
    });
  });

  it("reports a removed scaffold", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithAcceptedScaffold),
    );
    const onAnalyticsEvent = renderTracked();

    await userEvent.click(
      await screen.findByRole("button", { name: "Remove scaffold" }),
    );

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      componentType: "remove_scaffold_button",
      name: "Transformation Removal Requested",
    });
  });

  it("reports removing every scaffold as a restart", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyWithAcceptedScaffold),
    );
    const onAnalyticsEvent = renderTracked();

    await confirmStartAgain();

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      componentType: "remove_all_scaffolds_button",
      name: "Adaptation Restart Requested",
    });
  });

  it("reports restarting after a failed step", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: { ...generatedJob, status: "failed" } })),
    );
    const onAnalyticsEvent = renderTracked();

    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Start again" }));

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      componentType: "start_again_button",
      name: "Adaptation Restart Requested",
    });
  });

  it("reports asking for new suggestions, then what they offered", async () => {
    const retryJob = { ...generatingJob, id: "job-2", status: "queued" } as const;
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    retrySuggestionsMock.mockResolvedValueOnce(readyState({ job: retryJob }));
    getWorksheetScaffoldingMock.mockResolvedValue(
      readyState({
        job: { ...retryJob, status: "succeeded" },
        suggestions: [wordBankSuggestion],
      }),
    );
    const onAnalyticsEvent = renderTracked();

    await chooseMoreOption(REFRESH_SUGGESTIONS);
    await waitFor(() =>
      expect(onAnalyticsEvent).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Suggestions Displayed", jobId: "job-2" }),
      ),
    );

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      componentType: "generate_new_suggestions_button",
      name: "New Suggestions Requested",
    });
  });

  it("reports trying a failed suggestion run again", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened({
        ...readyWithAcceptedScaffold,
        job: { ...generatedJob, status: "failed" },
      }),
    );
    const onAnalyticsEvent = renderTracked();

    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      adaptationId: "adaptation-1",
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      componentType: "try_again_button",
      name: "New Suggestions Requested",
    });
  });

  it("reports a failed request without claiming the review succeeded", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithPendingReview));
    acceptReviewMock.mockRejectedValueOnce(new Error("request refused"));
    const onAnalyticsEvent = renderTracked();
    await userEvent.click(
      await screen.findByRole("button", { name: "Add to worksheet" }),
    );
    await screen.findByTestId("resource-adapter-worksheet-scaffolding-error");
    expect(onAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Transformation Review Requested",
        reviewAction: "accept",
      }),
    );
    expect(onAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Adaptation Request Failed",
        componentType: "resource_adapter_dialog",
        requestAction: "accept",
        adaptationId: "adaptation-1",
      }),
    );
    expect(onAnalyticsEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: "Transformation Reviewed" }),
    );
  });

  it("reports regeneration completed in the request response, once", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    retrySuggestionsMock.mockResolvedValueOnce({
      ...readyWithSuggestion,
      job: { ...generatedJob, id: "fast-job" },
    });
    const onAnalyticsEvent = renderTracked();
    await chooseMoreOption(REFRESH_SUGGESTIONS);
    await waitFor(() =>
      expect(onAnalyticsEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Suggestions Displayed",
          componentType: "resource_adapter_dialog",
          jobId: "fast-job",
        }),
      ),
    );
    expect(
      onAnalyticsEvent.mock.calls.filter(
        ([event]) =>
          event.name === "Suggestions Displayed" && event.jobId === "fast-job",
      ),
    ).toHaveLength(1);
  });

  it("reports failure already present in the first response", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(readyState({ job: { ...generatedJob, status: "failed" } })),
    );
    const onAnalyticsEvent = renderTracked();
    await screen.findByRole("alert");
    expect(onAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Adaptation Step Failed", jobId: "job-1" }),
    );
  });

  describe("with unfinished work", () => {
    beforeEach(() => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce({
        allowance: fullAccess,
        outcome: "resumable",
        resumable: {
          adaptationId: "adaptation-9",
          pendingScaffoldCount: 0,
          scaffoldCount: 1,
          updatedAt: "2026-02-03T09:00:00.000Z",
        },
      });
    });

    it("reports carrying on as a resumed start", async () => {
      getWorksheetScaffoldingMock.mockResolvedValue(
        readyState({ adaptationId: "adaptation-9" }),
      );
      const onAnalyticsEvent = renderTracked();

      await userEvent.click(await screen.findByRole("button", { name: "Carry on" }));
      await screen.findByRole("article", { name: "Adding fractions worksheet" });

      expect(onAnalyticsEvent.mock.calls.map(([event]) => event)).toEqual([
        {
          adaptationId: "adaptation-9",
          capabilityId: "worksheetScaffolding",
          packageVersion: expect.any(String),
          name: "Adaptation Started",
          componentType: "resource_adapter_dialog",
          accessTier: "full",
          startMode: "resumed",
        },
      ]);
    });

    it("reports viewing resumed suggestions without replaying their generation", async () => {
      getWorksheetScaffoldingMock.mockResolvedValue({
        ...readyWithSuggestion,
        adaptationId: "adaptation-9",
      });
      const onAnalyticsEvent = renderTracked();
      await userEvent.click(await screen.findByRole("button", { name: "Carry on" }));
      await screen.findByRole("group", { name: "Suggested scaffolds" });
      expect(onAnalyticsEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Suggestions Displayed",
          componentType: "resource_adapter_dialog",
          adaptationId: "adaptation-9",
        }),
      );
    });

    it("reports starting from the original as a restart", async () => {
      const onAnalyticsEvent = renderTracked();

      await userEvent.click(
        await screen.findByRole("button", { name: "Start from the original" }),
      );
      await screen.findByRole("article", { name: "Adding fractions worksheet" });

      expect(onAnalyticsEvent.mock.calls.map(([event]) => event)).toEqual([
        {
          adaptationId: "adaptation-9",
          capabilityId: "worksheetScaffolding",
          packageVersion: expect.any(String),
          componentType: "start_from_original_button",
          name: "Adaptation Restart Requested",
        },
        {
          adaptationId: "adaptation-1",
          capabilityId: "worksheetScaffolding",
          packageVersion: expect.any(String),
          name: "Adaptation Started",
          componentType: "resource_adapter_dialog",
          accessTier: "full",
          startMode: "new",
        },
      ]);
    });

    it("names the adaptation whose replacement the monthly limit refused", async () => {
      openWorksheetScaffoldingMock.mockResolvedValueOnce({
        allowance: limitedAllowance(0),
        outcome: "usageLimitReached",
        usageLimit: { kind: "adapted_resources_month", retryAt: anHourFromNow() },
      });
      const onAnalyticsEvent = renderTracked();

      await userEvent.click(
        await screen.findByRole("button", { name: "Start from the original" }),
      );
      await screen.findByRole("heading", {
        name: "You've adapted 3 resources this month",
      });

      expect(lastEvent(onAnalyticsEvent)).toMatchObject({
        name: "Usage Limit Reached",
        adaptationId: "adaptation-9",
        limitKind: "adapted_resources_month",
        requestAction: "open",
      });
    });
  });

  it("keeps the workflow working when the host's handler throws", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(opened(readyWithSuggestion));
    const handlerError = new Error("analytics down");
    const onError = vi.fn();
    renderDialog({
      onAnalyticsEvent: () => {
        throw handlerError;
      },
      onError,
    });

    await userEvent.click(
      await screen.findByRole("button", { name: "Add a word bank" }),
    );

    expect(applySuggestionMock).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(handlerError, { componentStack: null });
  });
});

describe("analytics payloads", () => {
  const DISPLAY_TEXT = "Shown text";

  const privateDocument: ResourceDocument = {
    ...documentWithPendingScaffold,
    metadata: { title: `${DISPLAY_TEXT} title` },
  };

  const privateSuggestion = {
    ...wordBankSuggestion,
    inputs: [
      {
        id: "supportLevel",
        kind: "choice",
        label: `${DISPLAY_TEXT} input label`,
        options: [
          {
            description: `${DISPLAY_TEXT} option description`,
            label: `${DISPLAY_TEXT} option label`,
            value: "low",
          },
        ],
      },
    ],
    label: `${DISPLAY_TEXT} label`,
    params: { supportLevel: "low" },
    reason: `${DISPLAY_TEXT} reason`,
  } as const;

  it("sends identifiers, never display text or document content", async () => {
    openWorksheetScaffoldingMock.mockResolvedValueOnce(
      opened(
        readyState({
          document: privateDocument,
          job: {
            failureMessage: null,
            id: "job-1",
            kind: "suggestions.generate",
            status: "running",
          },
        }),
      ),
    );
    getWorksheetScaffoldingMock.mockResolvedValue(
      readyState({
        document: privateDocument,
        job: generatedJob,
        suggestions: [privateSuggestion],
      }),
    );
    applySuggestionMock.mockResolvedValueOnce(
      readyState({
        document: privateDocument,
        pendingReview: {
          attemptId: "attempt-1",
          contentGuidance: [
            {
              category: "p/practical-activities",
              label: `${DISPLAY_TEXT} guidance label`,
            },
          ],
          contributionId: "contribution-1",
          kind: "scaffold-add-word-bank",
          label: `${DISPLAY_TEXT} review label`,
          reason: `${DISPLAY_TEXT} review reason`,
          supportLevel: "low",
          targetBlockId: "question-1",
        },
      }),
    );
    const onAnalyticsEvent = vi.fn();
    renderDialog({
      lesson: { ...lesson, title: `${DISPLAY_TEXT} lesson` },
      onAnalyticsEvent,
    });

    await userEvent.click(
      await screen.findByRole("button", { name: `${DISPLAY_TEXT} option label` }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Add to worksheet" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    const events = onAnalyticsEvent.mock.calls.map(([event]) => event);
    expect(events.map(({ name }) => name)).toEqual([
      "Adaptation Started",
      "Suggestions Displayed",
      "Transformation Requested",
      "Transformation Preview Displayed",
      "Content Guidance Displayed",
      "Transformation Review Requested",
      "Transformation Reviewed",
      "Resource Adapter Closed",
    ]);
    expect(JSON.stringify(events)).not.toContain(DISPLAY_TEXT);
  });
});
