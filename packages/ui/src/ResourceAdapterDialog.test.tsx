// @vitest-environment jsdom
import { type ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { OakThemeProvider, oakDefaultTheme } from "@oaknational/oak-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResourceAdapterDialog } from "./ResourceAdapterDialog.js";
import type { ResourceAdapterDialogProps } from "./ResourceAdapterDialog.js";
import type { LessonContext, ResourceAdapterCapability } from "./publicTypes.js";
import { acceptTerms, getTermsState } from "./terms.js";
import { openWorksheetScaffolding } from "./worksheetScaffolding.js";

vi.mock("./terms.js", () => ({ acceptTerms: vi.fn(), getTermsState: vi.fn() }));

vi.mock("./worksheetScaffolding.js", () => ({
  acceptWorksheetScaffoldingReview: vi.fn(),
  applyWorksheetScaffoldingSuggestion: vi.fn(),
  enqueueWorksheetScaffoldingDismissal: vi.fn(),
  enqueueWorksheetScaffoldingRemoval: vi.fn(),
  getWorksheetScaffolding: vi.fn(),
  openWorksheetScaffolding: vi.fn(() => new Promise(() => {})),
  retryWorksheetScaffoldingReview: vi.fn(),
  undoWorksheetScaffoldingReview: vi.fn(),
}));

const shell = vi.hoisted(() => ({ crash: false }));

vi.mock("@oaknational/oak-components", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@oaknational/oak-components")>();
  return {
    ...actual,
    OakModal: (props: Parameters<typeof actual.OakModal>[0]) => {
      if (shell.crash) throw new Error("dialog shell crash");
      return <actual.OakModal {...props} />;
    },
  };
});

const capability: ResourceAdapterCapability = {
  id: "worksheetScaffolding",
  label: "Scaffold practice tasks",
  resourceType: "worksheet",
};

const lesson: LessonContext = {
  availableResources: ["worksheet"],
  keyStageSlug: "ks2",
  yearGroupSlug: "year-6",
  lessonSlug: "adding-fractions",
  programmeSlug: "ks2-maths",
  subjectSlug: "maths",
  title: "Adding fractions",
};

function dialogProps(
  overrides: Partial<ResourceAdapterDialogProps> = {},
): ResourceAdapterDialogProps {
  return {
    apiBaseUrl: "https://resource-adapter-api.example",
    capability,
    getToken: async () => "clerk-token",
    isOpen: true,
    lesson,
    onClose: vi.fn(),
    onFinishSetup: vi.fn(),
    ...overrides,
  };
}

function renderWithTheme(children: ReactNode) {
  return render(
    <OakThemeProvider theme={oakDefaultTheme}>{children}</OakThemeProvider>,
  );
}

function renderDialog(overrides: Partial<ResourceAdapterDialogProps> = {}) {
  return renderWithTheme(<ResourceAdapterDialog {...dialogProps(overrides)} />);
}

beforeEach(() => {
  vi.mocked(getTermsState).mockResolvedValue({ accepted: true });
  vi.mocked(acceptTerms).mockResolvedValue({ accepted: true });
});

afterEach(() => {
  shell.crash = false;
  vi.restoreAllMocks();
});

describe("ResourceAdapterDialog", () => {
  it("labels the dialog with Aila's name", () => {
    renderDialog();

    expect(screen.getByRole("dialog", { name: "Aila | Oak's AI" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Aila | Oak's AI" }),
    ).toBeInTheDocument();
  });

  it("hands closing back to the host", async () => {
    const onClose = vi.fn();
    renderDialog({ onClose });

    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("reports the teacher closing the dialog", async () => {
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });

    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(onAnalyticsEvent).toHaveBeenCalledWith({
      capabilityId: "worksheetScaffolding",
      packageVersion: expect.any(String),
      name: "Resource Adapter Closed",
      componentType: "resource_adapter_dialog",
    });
  });

  it("contains a shell crash without removing host content", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shell.crash = true;
    renderWithTheme(
      <>
        <p>Host page content</p>
        <ResourceAdapterDialog {...dialogProps()} />
      </>,
    );

    expect(screen.getByText("Host page content")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const fallback = screen.getByTestId("resource-adapter-dialog-fallback");
    expect(fallback).toHaveFocus();
    expect(within(fallback).queryByRole("heading")).not.toBeInTheDocument();
  });

  it("keeps the shell fallback when the host rebuilds the capability prop", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shell.crash = true;
    const result = renderDialog();

    expect(screen.getByTestId("resource-adapter-dialog-fallback")).toBeVisible();
    // A reset would now render the modal, so the fallback only survives if the
    // rebuilt prop is not treated as a reset key.
    shell.crash = false;
    result.rerender(
      <OakThemeProvider theme={oakDefaultTheme}>
        <ResourceAdapterDialog {...dialogProps({ capability: { ...capability } })} />
      </OakThemeProvider>,
    );

    expect(screen.getByTestId("resource-adapter-dialog-fallback")).toBeVisible();
  });

  it("dismisses the shell fallback through the host callback", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shell.crash = true;
    const onClose = vi.fn();
    renderDialog({ onClose });

    fireEvent.click(
      within(screen.getByTestId("resource-adapter-dialog-fallback")).getByRole(
        "button",
        { name: "Dismiss" },
      ),
    );
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ORA's terms in the dialog", () => {
  beforeEach(() => {
    vi.mocked(getTermsState).mockResolvedValue({ accepted: false });
  });

  it("shows a loading heading while it checks the terms", () => {
    vi.mocked(getTermsState).mockReturnValue(new Promise(() => {}));
    renderDialog();

    expect(screen.getByRole("heading", { level: 3, name: "Loading…" })).toBeVisible();
    expect(openWorksheetScaffolding).not.toHaveBeenCalled();
  });

  it("shows the terms before the capability, with focus on their heading", async () => {
    const focused: Element[] = [];
    const recordFocus = (event: FocusEvent) => {
      if (event.target instanceof Element) focused.push(event.target);
    };
    document.addEventListener("focusin", recordFocus);
    renderDialog();

    const heading = await screen.findByRole("heading", {
      level: 3,
      name: "Before you adapt with AI",
    });
    const link = screen.getByRole("link", {
      name: /^terms and conditions ?\(opens in a new tab\)$/,
    });
    // Let the modal's focus lock run its deferred check.
    await new Promise((resolve) => setTimeout(resolve, 10));
    document.removeEventListener("focusin", recordFocus);

    expect(heading).toHaveFocus();
    expect(focused).not.toContain(link);
    expect(link).toHaveAttribute("target", "_blank");
    expect(openWorksheetScaffolding).not.toHaveBeenCalled();
  });

  it("records acceptance and continues to the capability", async () => {
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });

    await userEvent.click(
      await screen.findByRole("button", { name: "Accept and continue" }),
    );

    await waitFor(() => expect(openWorksheetScaffolding).toHaveBeenCalledOnce());
    expect(acceptTerms).toHaveBeenCalledWith(expect.objectContaining({ version: 1 }));
    expect(
      onAnalyticsEvent.mock.calls.filter(
        ([event]) => event.name === "Resource Adapter Terms Accepted",
      ),
    ).toEqual([
      [
        {
          name: "Resource Adapter Terms Accepted",
          capabilityId: "worksheetScaffolding",
          packageVersion: expect.any(String),
          componentType: "accept_terms_button",
          termsVersion: 1,
        },
      ],
    ]);
    expect(
      screen.queryByRole("heading", { name: "Before you adapt with AI" }),
    ).toBeNull();
  });

  it("keeps the terms and says so when acceptance is not recorded", async () => {
    vi.mocked(acceptTerms).mockRejectedValue(new Error("network"));
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });

    await userEvent.click(
      await screen.findByRole("button", { name: "Accept and continue" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't save that. Try again.",
    );
    expect(openWorksheetScaffolding).not.toHaveBeenCalled();
    expect(onAnalyticsEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: "Resource Adapter Terms Accepted" }),
    );
  });

  it("asks the teacher to reload when the terms they saw are out of date", async () => {
    vi.mocked(acceptTerms).mockResolvedValue({ accepted: false });
    const onAnalyticsEvent = vi.fn();
    renderDialog({ onAnalyticsEvent });

    await userEvent.click(
      await screen.findByRole("button", { name: "Accept and continue" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "These terms have changed. Reload the page to see the latest version.",
    );
    expect(openWorksheetScaffolding).not.toHaveBeenCalled();
    expect(onAnalyticsEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: "Resource Adapter Terms Accepted" }),
    );
  });

  it("goes back to the lesson without accepting", async () => {
    const onClose = vi.fn();
    renderDialog({ onClose });

    await userEvent.click(
      await screen.findByRole("button", { name: "Back to lesson" }),
    );

    expect(onClose).toHaveBeenCalledOnce();
    expect(acceptTerms).not.toHaveBeenCalled();
  });

  it("shows the terms again when the capability is refused for them", async () => {
    vi.mocked(getTermsState).mockResolvedValue({ accepted: true });
    vi.mocked(openWorksheetScaffolding).mockResolvedValueOnce({
      outcome: "needsTerms",
    });
    renderDialog();

    expect(
      await screen.findByRole("heading", {
        level: 3,
        name: "Before you adapt with AI",
      }),
    ).toBeVisible();
  });

  it("offers to check again when the check fails", async () => {
    vi.mocked(getTermsState)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ accepted: false });
    const onError = vi.fn();
    renderDialog({ onError });

    await userEvent.click(
      within(await screen.findByTestId("resource-adapter-terms-error")).getByRole(
        "button",
        { name: "Try again" },
      ),
    );

    expect(
      await screen.findByRole("heading", { name: "Before you adapt with AI" }),
    ).toBeVisible();
    expect(onError).toHaveBeenCalledWith(expect.any(Error), { componentStack: null });
  });
});
