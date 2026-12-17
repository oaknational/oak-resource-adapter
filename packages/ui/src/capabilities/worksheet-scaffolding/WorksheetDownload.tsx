"use client";

import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  OakButtonWithDropdown,
  OakFlex,
  OakIcon,
  OakP,
  OakSecondaryButton,
  OakSmallSecondaryButton,
  OakSpan,
} from "@oaknational/oak-components";
import type { LessonContext } from "@oaknational/resource-adapter-contracts";
import {
  worksheetExportFormats,
  type WorksheetDownloadAvailability,
  type WorksheetExportFormat,
  type WorksheetExportVariant,
} from "@oaknational/resource-adapter-contracts/internal";

import {
  AiMenuAnchor,
  AiMenuButton,
  AiMenuSection,
  LearnMoreSection,
} from "../../AiMenu.js";
import type { TrackAnalyticsEvent } from "../../analytics.js";
import { ResourceAdapterApiError } from "../../errors.js";
import type { GetToken, ResourceAdapterErrorHandler } from "../../publicTypes.js";
import {
  useResourceDownload,
  type ResourceDownloadState,
} from "../../useResourceDownload.js";
import { prepareWorksheetExport } from "../../worksheetScaffolding.js";

const lockedReasons: Record<
  Exclude<WorksheetDownloadAvailability, "available">,
  string
> = {
  original: "Add scaffolds to the worksheet to access downloads",
  review:
    "Add the scaffold under review to the worksheet or undo it to access downloads",
  busy: "Wait for the worksheet to finish updating to access downloads",
  unavailable: "This worksheet isn't available to download",
};

const sections = [
  {
    variant: "scaffolded",
    heading: "Scaffolded worksheet",
    filename: "Scaffolded_worksheet",
  },
  {
    variant: "original",
    heading: "Original worksheet",
    filename: "Original_worksheet",
  },
] as const satisfies readonly Readonly<{
  variant: WorksheetExportVariant;
  heading: string;
  filename: string;
}>[];

type DownloadTarget = Readonly<{
  key: string;
  format: WorksheetExportFormat;
  variant: WorksheetExportVariant;
}>;

function downloadTarget(
  variant: WorksheetExportVariant,
  format: WorksheetExportFormat,
): DownloadTarget {
  return { key: `${variant}.${format}`, format, variant };
}

function downloadMessage(
  state: ResourceDownloadState,
  variant: WorksheetExportVariant,
): string {
  switch (state.phase) {
    case "idle":
      return "";
    case "preparing":
      return variant === "original"
        ? "Preparing an editable Word document of the original worksheet."
        : "Preparing an editable Word document with your accepted changes.";
    case "downloading":
      return "Getting your Word document. Your changes are saved here.";
    case "refreshing":
      return "The worksheet has changed. Refreshing it before you download again.";
    case "done":
      return "Download generated";
    case "tooLarge":
      return "This worksheet is too large to download as a Word document. Your changes are saved here.";
    case "error": {
      if (state.stage === "refresh")
        return "We couldn’t refresh the worksheet. Your changes are saved here. Try again.";
      if (state.error instanceof ResourceAdapterApiError && state.error.status === 401)
        return "Sign in again, then retry your download. Your changes are saved here.";
      if (state.stage === "delivery")
        return "We couldn’t download your Word document. Your changes are saved here. Try again.";
      return "We couldn’t prepare your Word document. Your changes are saved here. Try again.";
    }
  }
}

function refreshedMessage(availability: WorksheetDownloadAvailability): string {
  return availability === "available"
    ? "Worksheet refreshed. You can try downloading again."
    : `Worksheet refreshed. ${lockedReasons[availability]}.`;
}

type WorksheetDownloadContextValue = Readonly<{
  active: boolean;
  availability: WorksheetDownloadAvailability;
  failed: boolean;
  feedback: string;
  phase: ResourceDownloadState["phase"];
  select: (target: DownloadTarget) => void;
  tooLargeKeys: ReadonlySet<string>;
}>;

const WorksheetDownloadContext = createContext<WorksheetDownloadContextValue | null>(
  null,
);

function useWorksheetDownloadContext(): WorksheetDownloadContextValue {
  const context = useContext(WorksheetDownloadContext);
  if (context === null) {
    throw new Error("Render worksheet downloads inside WorksheetDownloadProvider.");
  }
  return context;
}

/** Holds one download, so every menu for it shows the same progress. */
export function WorksheetDownloadProvider({
  children,
  apiBaseUrl,
  getToken,
  adaptationId,
  resourceDocumentId,
  lesson,
  availability,
  onRefresh,
  worksheetWasRefreshed = false,
  onError,
  track,
}: Readonly<{
  children: ReactNode;
  apiBaseUrl: string;
  getToken: GetToken;
  adaptationId: string;
  resourceDocumentId: string;
  lesson: LessonContext;
  availability: WorksheetDownloadAvailability;
  onRefresh: () => Promise<void>;
  worksheetWasRefreshed?: boolean;
  onError?: ResourceAdapterErrorHandler | undefined;
  track: TrackAnalyticsEvent;
}>) {
  const [lastTarget, setLastTarget] = useState<DownloadTarget | null>(null);
  const { state, download, tooLargeKeys } = useResourceDownload<DownloadTarget>({
    apiBaseUrl,
    getToken,
    resourceDocumentId,
    enabled: availability === "available",
    prepare: (target, signal) =>
      prepareWorksheetExport({
        apiBaseUrl,
        getToken,
        resourceDocumentId,
        adaptationId,
        format: target.format,
        variant: target.variant,
        signal,
      }),
    onStale: onRefresh,
    onDownloaded: (target) =>
      track({
        name:
          target.variant === "original"
            ? "Original Resource Downloaded"
            : "Adapted Resource Downloaded",
        adaptationId,
        componentType: "download_menu_item",
        format: target.format,
        lessonSlug: lesson.lessonSlug,
        subjectSlug: lesson.subjectSlug,
        keyStageSlug: lesson.keyStageSlug,
        yearGroupSlug: lesson.yearGroupSlug,
        resourceType: ["worksheet"],
      }),
    onFailed: () =>
      track({
        name: "Adaptation Request Failed",
        componentType: "resource_adapter_dialog",
        adaptationId,
        requestAction: "download",
      }),
    onError,
  });
  // useResourceDownload returns a new download on every render.
  const latestDownload = useRef(download);
  useEffect(() => {
    latestDownload.current = download;
  });
  const select = useCallback((target: DownloadTarget) => {
    setLastTarget(target);
    void latestDownload.current(target);
  }, []);

  return (
    <WorksheetDownloadState
      availability={availability}
      lastVariant={lastTarget?.variant ?? "scaffolded"}
      onSelect={select}
      state={state}
      tooLargeKeys={tooLargeKeys}
      worksheetWasRefreshed={worksheetWasRefreshed}
    >
      {children}
    </WorksheetDownloadState>
  );
}

export function WorksheetDownloadState({
  availability,
  children,
  lastVariant,
  onSelect,
  state,
  tooLargeKeys,
  worksheetWasRefreshed,
}: Readonly<{
  availability: WorksheetDownloadAvailability;
  children: ReactNode;
  lastVariant: WorksheetExportVariant;
  onSelect: (target: DownloadTarget) => void;
  state: ResourceDownloadState;
  tooLargeKeys: ReadonlySet<string>;
  worksheetWasRefreshed: boolean;
}>) {
  const { phase } = state;
  const message = downloadMessage(state, lastVariant);
  const feedback =
    message || (worksheetWasRefreshed ? refreshedMessage(availability) : "");
  const value = useMemo(
    () => ({
      active:
        phase === "preparing" || phase === "downloading" || phase === "refreshing",
      availability,
      failed: phase === "error" || phase === "tooLarge",
      feedback,
      phase,
      select: onSelect,
      tooLargeKeys,
    }),
    [availability, feedback, onSelect, phase, tooLargeKeys],
  );
  return (
    <WorksheetDownloadContext.Provider value={value}>
      {children}
    </WorksheetDownloadContext.Provider>
  );
}

function DownloadMenu({
  align,
  buttonComponent,
  label,
}: Readonly<{
  align: "end" | "start";
  buttonComponent: typeof OakSecondaryButton | typeof OakSmallSecondaryButton;
  label: string;
}>) {
  const { active, availability, select, tooLargeKeys } = useWorksheetDownloadContext();
  return (
    <AiMenuAnchor align={align}>
      <OakButtonWithDropdown
        buttonComponent={buttonComponent}
        dropdownProps={{ "aria-label": "Download worksheet", role: "menu" }}
        primaryActionText={label}
      >
        {availability === "available" ? (
          sections.map(({ variant, heading, filename }, index) => (
            <Fragment key={variant}>
              {index > 0 && <OakButtonWithDropdown.Divider />}
              <AiMenuSection heading={heading}>
                {worksheetExportFormats.map((format) => {
                  const target = downloadTarget(variant, format);
                  return (
                    <AiMenuButton
                      disabled={active || tooLargeKeys.has(target.key)}
                      iconName="download"
                      key={format}
                      onSelect={() => select(target)}
                    >
                      {`${filename}.${format}`}
                    </AiMenuButton>
                  );
                })}
              </AiMenuSection>
            </Fragment>
          ))
        ) : (
          // Focusable but inert, so arrow keys reach it and screen readers announce it.
          <OakSpan
            $color="text-error"
            $font="body-2"
            $ph="spacing-8"
            $pv="spacing-8"
            aria-disabled="true"
            role="menuitem"
            tabIndex={0}
          >
            {lockedReasons[availability]}
          </OakSpan>
        )}
        <LearnMoreSection />
      </OakButtonWithDropdown>
    </AiMenuAnchor>
  );
}

export function WorksheetDownload() {
  const { failed, feedback, phase } = useWorksheetDownloadContext();
  return (
    <OakFlex
      $alignItems={["flex-start", "center"]}
      $flexDirection={["column", "row"]}
      $gap="spacing-16"
      data-summary-control="download"
    >
      <DownloadMenu
        align="start"
        buttonComponent={OakSecondaryButton}
        label="Download worksheet"
      />
      <OakFlex
        $alignItems="center"
        $gap="spacing-8"
        aria-label="Download status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {(phase === "done" || failed) && (
          <OakIcon
            iconName={phase === "done" ? "tick" : "warning"}
            $colorFilter={phase === "done" ? "icon-success" : "icon-error"}
            $width="spacing-24"
            $minWidth="spacing-24"
            $height="spacing-24"
            aria-hidden="true"
          />
        )}
        <OakP $font="body-2" $color="text-primary">
          {feedback}
        </OakP>
      </OakFlex>
    </OakFlex>
  );
}

export function CompactWorksheetDownload() {
  const { failed, feedback } = useWorksheetDownloadContext();
  return (
    <OakFlex
      $alignItems="center"
      $columnGap="spacing-12"
      $flexWrap="wrap"
      data-summary-control="download"
    >
      <DownloadMenu
        align="end"
        buttonComponent={OakSmallSecondaryButton}
        label="Download"
      />
      {failed && (
        // The panel's status region announces this text, so the copy here stays silent.
        <OakP $font="body-3" aria-hidden="true">
          {feedback}
        </OakP>
      )}
    </OakFlex>
  );
}
