"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  OakBox,
  OakFlex,
  OakP,
  OakPrimaryButton,
  OakSmallSecondaryButton,
  parseColor,
} from "@oaknational/oak-components";
import {
  contributionIdsInDocument,
  type ResourceNode,
} from "@oaknational/resource-document";
import { styled } from "styled-components";

import { AllowanceNotice } from "../../AllowanceNotice.js";
import { rememberOnboardingTrip } from "../../onboardingTrip.js";
import { ResourceAdapterUnavailableMessage } from "../../ResourceAdapterErrorBoundary.js";
import { ResourceDocumentRenderer } from "../../resource-document/ResourceDocumentRenderer.js";
import type { TrackAnalyticsEvent } from "../../analytics.js";
import type { WorksheetScaffoldingJobKind } from "@oaknational/resource-adapter-contracts/internal";
import type {
  GetToken,
  LessonContext,
  ResourceAdapterErrorHandler,
} from "../../publicTypes.js";
import { LoadingScreen } from "./LoadingScreen.js";
import {
  AddedScaffold,
  PendingReviewControls,
  ScaffoldingSuggestion,
} from "./PendingReviewControls.js";
import { ResumeChoice } from "./ResumeChoice.js";
import { ScaffoldNotice } from "./ScaffoldNotice.js";
import {
  ScaffoldProgress,
  SuggestionGroup,
  groupSuggestionsByTarget,
} from "./SuggestionGroup.js";
import { ActionRow } from "./styles.js";
import { SummaryBar } from "./SummaryBar.js";
import {
  MoreOptionsMenu,
  StartAgainConfirmation,
  SummaryPanel,
  type MoreOption,
} from "./SummaryPanel.js";
import { useWorksheetScaffolding } from "./useWorksheetScaffolding.js";
import { ViewHeader } from "./ViewHeader.js";
import { WithheldScaffoldNotice } from "./WithheldScaffoldNotice.js";
import {
  CompactWorksheetDownload,
  WorksheetDownload,
  WorksheetDownloadProvider,
} from "./WorksheetDownload.js";
import {
  StickyWorkflowStatus,
  WorkflowAlert,
  WorkflowFrame,
  WorkflowStatusBanner,
} from "./WorkflowStatusBanner.js";
import {
  downloadAvailability,
  jobIsBusy,
  type ReadyWorkflow,
  type WorkflowState,
  worksheetWasRefreshed,
} from "./workflowState.js";
import {
  APPLYING_SCAFFOLD_STATUS,
  LOADING_STATUS,
  MODEL_INVOCATION_PAUSED_STATUS,
  NEEDS_SETUP_STATUS,
  PREPARING_SCAFFOLDS_STATUS,
  failureNotice,
  foundNoScaffolds,
  readyStatus,
  scaffoldCounts,
  scaffoldTally,
  startAgainMessage,
  type WorkflowStatus,
} from "./workflowStatus.js";
import { VisibleLoadingSpinner } from "../../VisibleLoadingSpinner.js";

export type WorksheetScaffoldingWorkflowProps = Readonly<{
  apiBaseUrl: string;
  capabilityLabel: string;
  getToken: GetToken;
  isOpen: boolean;
  lesson: LessonContext;
  onClose: () => void;
  onError?: ResourceAdapterErrorHandler;
  onFinishSetup: () => void;
  /** Shows ORA's terms in place of the workflow. */
  onTermsRequired: () => void;
  track: TrackAnalyticsEvent;
}>;

function ResumeChoiceWorkflow({
  frameRef,
  onResume,
  onStartFresh,
  state,
}: Readonly<{
  frameRef: RefObject<HTMLDivElement | null>;
  onResume: () => void;
  onStartFresh: () => void;
  state: Extract<WorkflowState, { status: "choosing" }>;
}>) {
  return (
    <WorkflowFrame frameRef={frameRef} status={null}>
      <ResumeChoice
        onResume={onResume}
        onStartFresh={onStartFresh}
        resumable={state.resumable}
      />
    </WorkflowFrame>
  );
}

function NeedsSetupWorkflow({
  frameRef,
  lesson,
  onFinishSetup,
}: Readonly<{
  frameRef: RefObject<HTMLDivElement | null>;
  lesson: LessonContext;
  onFinishSetup: () => void;
}>) {
  return (
    <WorkflowFrame frameRef={frameRef} status={NEEDS_SETUP_STATUS}>
      <WorkflowStatusBanner
        cta={
          <OakPrimaryButton
            onClick={() => {
              rememberOnboardingTrip(lesson);
              onFinishSetup();
            }}
          >
            Finish setup
          </OakPrimaryButton>
        }
        status={NEEDS_SETUP_STATUS}
      />
    </WorkflowFrame>
  );
}

function ErrorWorkflow({
  frameRef,
  onTryAgain,
}: Readonly<{
  frameRef: RefObject<HTMLDivElement | null>;
  onTryAgain: () => void;
}>) {
  return (
    <WorkflowFrame frameRef={frameRef} status={null}>
      <ResourceAdapterUnavailableMessage
        focusOnMount
        message="Worksheet scaffolding could not be loaded."
        onTryAgain={onTryAgain}
        testId="resource-adapter-worksheet-scaffolding-error"
      />
    </WorkflowFrame>
  );
}

const WorksheetArea = styled.div`
  position: relative;
`;

const WorkingOverlay = styled.div`
  position: absolute;
  inset: 0;
  z-index: 0;
  background: ${parseColor("bg-primary")};
  opacity: 0.75;
`;

function Worksheet({
  children,
  isWorking,
}: Readonly<{ children: ReactNode; isWorking: boolean }>) {
  return (
    <WorksheetArea>
      <OakFlex
        $ba="border-solid-m"
        $borderColor="border-primary"
        $flexDirection="column"
        $gap="spacing-24"
        $pa={["spacing-16", "spacing-40"]}
      >
        {children}
      </OakFlex>
      {isWorking && (
        <WorkingOverlay
          aria-hidden="true"
          data-testid="worksheet-scaffolding-working-overlay"
        />
      )}
    </WorksheetArea>
  );
}

function BarStatus({
  status,
  tally,
}: Readonly<{ status: WorkflowStatus | null; tally: string }>) {
  if (status?.tone !== "working") {
    return <OakP $font="body-3-bold">{tally}</OakP>;
  }
  return (
    <OakFlex $alignItems="center" $gap="spacing-8">
      <VisibleLoadingSpinner aria-hidden="true" />
      <OakP $font="body-3-bold">{status.title ?? status.message}</OakP>
    </OakFlex>
  );
}

function PendingScaffoldFrame({
  children,
  isRetryingReview,
  name,
  reviewControls,
}: Readonly<{
  children: ReactNode;
  isRetryingReview: boolean;
  name: string | undefined;
  reviewControls: ReactNode;
}>) {
  const focusAfter = useFocusAfterLoadingScreen(isRetryingReview);

  return (
    <OakBox ref={focusAfter.frame} tabIndex={-1}>
      <ScaffoldProgress isWorking={isRetryingReview} />
      {!isRetryingReview && (
        <ScaffoldingSuggestion name={name}>
          {children}
          {reviewControls}
        </ScaffoldingSuggestion>
      )}
    </OakBox>
  );
}

function frameContributionContent(
  {
    acceptedRef,
    isRetryingReview,
    name,
    onRemove,
    pendingReview,
    removeDisabled,
    reviewControls,
  }: Readonly<{
    acceptedRef: (node: HTMLDivElement | null) => void;
    isRetryingReview: boolean;
    name: string | undefined;
    onRemove: () => void;
    pendingReview: boolean;
    removeDisabled: boolean;
    reviewControls: ReactNode;
  }>,
  children: ReactNode,
) {
  return pendingReview ? (
    <PendingScaffoldFrame
      isRetryingReview={isRetryingReview}
      name={name}
      reviewControls={reviewControls}
    >
      {children}
    </PendingScaffoldFrame>
  ) : (
    <AddedScaffold
      disabled={removeDisabled}
      frameRef={acceptedRef}
      name={name}
      onRemove={onRemove}
    >
      {children}
    </AddedScaffold>
  );
}

/**
 * The loading screen's heading takes focus, so focus needs a new home when it
 * goes: the next view's target, or else its frame. A view that focuses itself
 * on mount, such as the error message, keeps that focus.
 */
function useFocusAfterLoadingScreen(showing: boolean) {
  const frame = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const wasShowing = useRef(false);
  useEffect(() => {
    // Only focus the work took away is restored; a teacher who moved on keeps theirs.
    const focusWasLost =
      document.activeElement === null || document.activeElement === document.body;
    if (wasShowing.current && !showing && focusWasLost) {
      (target.current ?? frame.current)?.focus();
    }
    wasShowing.current = showing;
  }, [showing]);
  return { frame, target };
}

/** Where a Start again confirmation opened, and the worksheet state it answers to. */
type StartAgainOrigin = Readonly<
  { from: "panel"; adaptationId: string } | { from: "banner"; jobId: string }
>;

/**
 * Where an open confirmation shows. It goes once there is nothing left to
 * remove, or the worksheet or failure it was opened for has gone.
 */
function startAgainPlacement(
  origin: StartAgainOrigin | null,
  {
    adaptationId,
    failedJobId,
    hasScaffoldsInDocument,
  }: Readonly<{
    adaptationId: string;
    failedJobId: string | undefined;
    hasScaffoldsInDocument: boolean;
  }>,
): StartAgainOrigin["from"] | null {
  if (origin === null || !hasScaffoldsInDocument) return null;
  const stillApplies =
    origin.from === "panel"
      ? origin.adaptationId === adaptationId
      : origin.jobId === failedJobId;
  return stillApplies ? origin.from : null;
}

function moreOptionsFor({
  hasPendingReview,
  hasScaffoldsInDocument,
  isFailed,
  isWorking,
  modelWorkRefused,
  noScaffoldsFound,
  onRefresh,
  onStartAgain,
  refreshingSuggestions,
  suggestedCount,
}: Readonly<{
  hasPendingReview: boolean;
  hasScaffoldsInDocument: boolean;
  isFailed: boolean;
  isWorking: boolean;
  modelWorkRefused: boolean;
  noScaffoldsFound: boolean;
  onRefresh: () => void;
  onStartAgain: () => void;
  refreshingSuggestions: boolean;
  suggestedCount: number;
}>): MoreOption[] {
  if (isFailed) return [];
  const options: MoreOption[] = [];
  // A refresh in progress keeps its menu item, disabled, so the menu holding
  // focus stays on screen.
  const canAskForNewSuggestions =
    !hasPendingReview &&
    !modelWorkRefused &&
    (hasScaffoldsInDocument ||
      suggestedCount > 0 ||
      noScaffoldsFound ||
      refreshingSuggestions);
  if (canAskForNewSuggestions) {
    options.push({
      description:
        suggestedCount > 0
          ? "Replaces the ones you haven't added yet"
          : "Asks Aila to look again",
      disabled: isWorking,
      label:
        suggestedCount > 0
          ? `Refresh suggestions (${suggestedCount})`
          : "Refresh suggestions",
      onSelect: onRefresh,
    });
  }
  if (hasScaffoldsInDocument) {
    options.push({
      description: "Removes everything you've added",
      disabled: isWorking,
      label: "Start again",
      onSelect: onStartAgain,
    });
  }
  return options;
}

function FailedJobBanner({
  alertRef,
  confirmation,
  hasPendingReview,
  kind,
  onStartAgain,
  onTryAgain,
  tryAgainDisabled,
}: Readonly<{
  alertRef: ReturnType<typeof useFocusAfterLoadingScreen>["target"];
  /** Replaces the banner's buttons while it is open. */
  confirmation: ReactNode;
  hasPendingReview: boolean;
  kind: WorksheetScaffoldingJobKind;
  onStartAgain: () => void;
  onTryAgain: (() => void) | null;
  tryAgainDisabled: boolean;
}>) {
  const actions = (
    <ActionRow>
      {onTryAgain !== null && (
        <OakSmallSecondaryButton
          disabled={tryAgainDisabled}
          iconName="retake"
          onClick={onTryAgain}
        >
          Try again
        </OakSmallSecondaryButton>
      )}
      <OakSmallSecondaryButton iconName="retake" onClick={onStartAgain}>
        Start again
      </OakSmallSecondaryButton>
    </ActionRow>
  );
  const { message, title } = failureNotice(kind, {
    canTryAgain: onTryAgain !== null,
    hasPendingReview,
  });
  return (
    <StickyWorkflowStatus>
      <WorkflowAlert aria-atomic="true" ref={alertRef} role="alert" tabIndex={-1}>
        <ScaffoldNotice
          actions={confirmation === null ? actions : undefined}
          leadIn={title}
          leadInTag="h3"
          message={message}
          tone="error"
        />
      </WorkflowAlert>
      {confirmation}
    </StickyWorkflowStatus>
  );
}

/**
 * Work that keeps the worksheet on screen disables or removes the control that
 * started it, and the browser then drops focus to the page.
 */
function useInPlaceFocus() {
  const summaryPanel = useRef<HTMLDivElement>(null);
  const [startAgainFrom, setStartAgainFrom] = useState<StartAgainOrigin | null>(null);
  const acceptedContributionId = useRef<string | null>(null);
  return {
    setStartAgainFrom,
    startAgainFrom,
    summaryPanel,
    markAccepted: (contributionId: string) => {
      acceptedContributionId.current = contributionId;
    },
    focusIfAccepted: (contributionId: string) => (node: HTMLDivElement | null) => {
      if (node !== null && acceptedContributionId.current === contributionId) {
        acceptedContributionId.current = null;
        node.focus();
      }
    },
  };
}

/** What Try again does after a failed job, or null when nothing can run again. */
function failedJobRetry(
  failedJob: Readonly<{ attemptId?: string }> | undefined,
  {
    canRetrySuggestions,
    hasPendingReview,
  }: Readonly<{ canRetrySuggestions: boolean; hasPendingReview: boolean }>,
  {
    retryAttempt,
    retrySuggestions,
  }: Pick<WorksheetScaffolding, "retryAttempt" | "retrySuggestions">,
): (() => void) | null {
  if (canRetrySuggestions) {
    return () => retrySuggestions("try_again_button");
  }
  const attemptId = hasPendingReview ? undefined : failedJob?.attemptId;
  return attemptId === undefined ? null : () => retryAttempt(attemptId);
}

export type WorksheetScaffolding = ReturnType<typeof useWorksheetScaffolding>;

export function WorksheetScaffoldingWorkflow(props: WorksheetScaffoldingWorkflowProps) {
  const workflow = useWorksheetScaffolding(props);
  return <WorksheetScaffoldingView {...props} workflow={workflow} />;
}

export function WorksheetScaffoldingView({
  workflow,
  ...props
}: WorksheetScaffoldingWorkflowProps & Readonly<{ workflow: WorksheetScaffolding }>) {
  const { state } = workflow;

  if (state.status === "idle") {
    return null;
  }

  const showsLoadingScreen =
    state.status === "loading" ||
    (state.status === "ready" && state.preparingFirstSuggestions);

  // The header toggles inside one wrapper: remounting WorkflowContent when
  // loading ends would lose the focus that useFocusAfterLoadingScreen restores.
  return (
    <OakFlex $flexDirection="column" $gap="spacing-16" $flexGrow={1}>
      {!showsLoadingScreen && state.status !== "allowanceNotice" && (
        <ViewHeader onBackToLesson={props.onClose} />
      )}
      <WorkflowContent
        showsLoadingScreen={showsLoadingScreen}
        workflowProps={props}
        workflow={workflow}
      />
    </OakFlex>
  );
}

function WorkflowContent({
  showsLoadingScreen,
  workflowProps,
  workflow,
}: Readonly<{
  showsLoadingScreen: boolean;
  workflowProps: WorksheetScaffoldingWorkflowProps;
  workflow: WorksheetScaffolding;
}>) {
  const { confirmSpend, resume, startFresh, state, tryAgain } = workflow;
  const focusAfter = useFocusAfterLoadingScreen(showsLoadingScreen);
  const inPlaceFocus = useInPlaceFocus();

  if (state.status === "idle") {
    return null;
  }

  // Loading and preparing share one mounted screen, so its tip and focus carry
  // over when loading leads straight into preparing.
  if (showsLoadingScreen || state.status === "loading") {
    const status =
      state.status === "loading" ? LOADING_STATUS : PREPARING_SCAFFOLDS_STATUS;
    return (
      <WorkflowFrame frameRef={focusAfter.frame} status={status}>
        <LoadingScreen heading={status.message} />
      </WorkflowFrame>
    );
  }
  if (state.status === "choosing") {
    return (
      <ResumeChoiceWorkflow
        frameRef={focusAfter.frame}
        onResume={resume}
        onStartFresh={() =>
          startFresh(state.resumable.adaptationId, "start_from_original_button")
        }
        state={state}
      />
    );
  }
  if (state.status === "allowanceNotice") {
    return (
      <AllowanceNotice
        allowance={state.allowance}
        onBack={workflowProps.onClose}
        onContinue={confirmSpend}
      />
    );
  }
  if (state.status === "modelInvocationPaused") {
    return (
      <WorkflowFrame
        frameRef={focusAfter.frame}
        status={MODEL_INVOCATION_PAUSED_STATUS}
      >
        <WorkflowStatusBanner cta={null} status={MODEL_INVOCATION_PAUSED_STATUS} />
      </WorkflowFrame>
    );
  }
  if (state.status === "needsSetup") {
    return (
      <NeedsSetupWorkflow
        frameRef={focusAfter.frame}
        lesson={workflowProps.lesson}
        onFinishSetup={workflowProps.onFinishSetup}
      />
    );
  }
  if (state.status === "error") {
    return <ErrorWorkflow frameRef={focusAfter.frame} onTryAgain={tryAgain} />;
  }

  return renderReadyWorkflow({
    focusAfter,
    inPlaceFocus,
    state,
    workflow,
    workflowProps,
  });
}

/**
 * A render function rather than a component: WorkflowFrame must stay the same
 * element as the loading screen's, or its status region remounts.
 */
function renderReadyWorkflow({
  focusAfter,
  inPlaceFocus,
  state,
  workflow,
  workflowProps,
}: Readonly<{
  focusAfter: ReturnType<typeof useFocusAfterLoadingScreen>;
  inPlaceFocus: ReturnType<typeof useInPlaceFocus>;
  state: ReadyWorkflow;
  workflow: WorksheetScaffolding;
  workflowProps: WorksheetScaffoldingWorkflowProps;
}>) {
  const {
    acceptReview,
    applySuggestion,
    removeContribution,
    refresh,
    retryAttempt,
    retrySuggestions,
    retryTransformationReview,
    startFresh,
    dismissTarget,
    tryAgain,
    undoReview,
  } = workflow;

  const { applyingSuggestion } = state;
  const isWorking =
    applyingSuggestion !== null || state.actionIsPending || jobIsBusy(state.value);
  const failedJob = state.value.job?.status === "failed" ? state.value.job : undefined;

  const listedSuggestions =
    applyingSuggestion?.listedSuggestions ?? state.value.suggestions;
  const contributionCount = contributionIdsInDocument(state.value.document).length;
  const suggestedCount = listedSuggestions.length;
  const status = readyStatus(
    state.value,
    suggestedCount,
    contributionCount,
    applyingSuggestion !== null,
  );
  const counts = scaffoldCounts(state.value, suggestedCount, contributionCount);
  // The spinner on the question announces an application, so only the summaries
  // show it; the status region keeps announcing the standing summary.
  const displayedStatus =
    applyingSuggestion === null ? status : APPLYING_SCAFFOLD_STATUS;
  const suggestionsByTarget = groupSuggestionsByTarget(listedSuggestions);
  const modelWorkRefused = state.value.modelWorkBlocked !== null;

  const renderSuggestionGroup = (targetBlockId: string | null) => {
    const suggestions = suggestionsByTarget.get(targetBlockId);
    return suggestions === undefined ? null : (
      <SuggestionGroup
        applyDisabled={modelWorkRefused}
        applyingSuggestionId={applyingSuggestion?.id ?? null}
        disabled={isWorking}
        onApply={applySuggestion}
        onDismiss={() => dismissTarget(targetBlockId)}
        suggestions={suggestions}
      />
    );
  };

  const { pendingReview, withheld } = state.value;
  const hasPendingReview = pendingReview !== null;

  const renderWithheldNotice = (targetBlockId: string | null) =>
    withheld?.targetBlockId !== targetBlockId ? null : (
      <WithheldScaffoldNotice
        disabled={isWorking || modelWorkRefused}
        keepsEarlierVersion={hasPendingReview}
        key={withheld.attemptId}
        onTryAgain={() => retryAttempt(withheld.attemptId)}
        safetyResult={withheld.safetyResult}
      />
    );

  const reviewControls = pendingReview !== null && (
    <PendingReviewControls
      contentGuidance={pendingReview.contentGuidance}
      disabled={isWorking}
      onAccept={() => {
        inPlaceFocus.markAccepted(pendingReview.contributionId);
        acceptReview();
      }}
      onRetry={retryTransformationReview}
      onUndo={undoReview}
      reason={pendingReview.reason}
      retryDisabled={modelWorkRefused}
    />
  );
  const isRetryingReview =
    state.value.job?.kind === "transformations.retry" && jobIsBusy(state.value);

  const decorations = {
    renderAfterNode: (node: ResourceNode) => (
      <>
        {renderWithheldNotice(node.id)}
        {renderSuggestionGroup(node.id)}
      </>
    ),
    frameContribution: (contributionId: string, children: ReactNode) =>
      frameContributionContent(
        {
          acceptedRef: inPlaceFocus.focusIfAccepted(contributionId),
          isRetryingReview,
          name: state.value.scaffoldNames[contributionId],
          onRemove: () => removeContribution(contributionId),
          pendingReview: pendingReview?.contributionId === contributionId,
          // Removal waits for the pending scaffold to be accepted or undone.
          removeDisabled: isWorking || hasPendingReview,
          reviewControls,
        },
        children,
      ),
  };

  const hasScaffoldsInDocument = contributionCount > 0;
  const hasAcceptedScaffolds = counts.added > 0;

  const tryFailedJobAgain = failedJobRetry(
    failedJob,
    {
      canRetrySuggestions:
        failedJob?.kind === "suggestions.generate" &&
        hasScaffoldsInDocument &&
        !hasPendingReview,
      hasPendingReview,
    },
    workflow,
  );

  const { setStartAgainFrom } = inPlaceFocus;
  const origin = inPlaceFocus.startAgainFrom;
  const startAgainFrom = startAgainPlacement(origin, {
    adaptationId: state.value.adaptationId,
    failedJobId: failedJob?.id,
    hasScaffoldsInDocument,
  });
  // A closed confirmation forgets its origin, or the next added scaffold would
  // bring it back.
  if (origin !== null && startAgainFrom === null) setStartAgainFrom(null);
  const startAgainConfirmation = (onConfirm: () => void, returnFocusTo: () => void) => (
    <StartAgainConfirmation
      message={startAgainMessage(counts.added, hasPendingReview)}
      onCancel={() => {
        setStartAgainFrom(null);
        returnFocusTo();
      }}
      onConfirm={() => {
        setStartAgainFrom(null);
        onConfirm();
      }}
    />
  );
  const moreOptions = moreOptionsFor({
    hasPendingReview,
    hasScaffoldsInDocument,
    isFailed: failedJob !== undefined,
    isWorking,
    modelWorkRefused,
    noScaffoldsFound: foundNoScaffolds(state.value, suggestedCount),
    onRefresh: () => retrySuggestions("generate_new_suggestions_button"),
    onStartAgain: () =>
      setStartAgainFrom({ from: "panel", adaptationId: state.value.adaptationId }),
    refreshingSuggestions:
      state.value.job?.kind === "suggestions.generate" && jobIsBusy(state.value),
    suggestedCount,
  });
  const moreOptionsMenu = (align: "end" | "start") =>
    moreOptions.length === 0 || startAgainFrom !== null ? null : (
      <MoreOptionsMenu align={align} options={moreOptions} />
    );

  return (
    <WorkflowFrame frameRef={focusAfter.frame} status={status}>
      <WorksheetDownloadProvider
        adaptationId={state.value.adaptationId}
        apiBaseUrl={workflowProps.apiBaseUrl}
        availability={downloadAvailability(state)}
        getToken={workflowProps.getToken}
        lesson={workflowProps.lesson}
        onError={workflowProps.onError}
        onRefresh={refresh}
        resourceDocumentId={state.value.resourceDocumentId}
        track={workflowProps.track}
        worksheetWasRefreshed={worksheetWasRefreshed(state)}
      >
        <SummaryPanel
          bar={
            <SummaryBar>
              <OakFlex $flexBasis={["100%", "spacing-0"]} $flexGrow={1}>
                <BarStatus status={displayedStatus} tally={scaffoldTally(counts)} />
              </OakFlex>
              {moreOptionsMenu("end")}
              {hasAcceptedScaffolds && <CompactWorksheetDownload />}
            </SummaryBar>
          }
          confirmation={
            startAgainFrom === "panel"
              ? startAgainConfirmation(
                  () =>
                    startFresh(state.value.adaptationId, "remove_all_scaffolds_button"),
                  () => inPlaceFocus.summaryPanel.current?.focus(),
                )
              : null
          }
          download={hasAcceptedScaffolds ? <WorksheetDownload /> : null}
          focusRef={
            status !== null && failedJob === undefined ? focusAfter.target : undefined
          }
          heading={workflowProps.capabilityLabel}
          moreOptions={moreOptionsMenu("start")}
          panelRef={inPlaceFocus.summaryPanel}
          status={displayedStatus}
        />
      </WorksheetDownloadProvider>
      {failedJob !== undefined && (
        <FailedJobBanner
          alertRef={focusAfter.target}
          confirmation={
            startAgainFrom === "banner"
              ? startAgainConfirmation(tryAgain, () =>
                  focusAfter.target.current?.focus(),
                )
              : null
          }
          hasPendingReview={hasPendingReview}
          kind={failedJob.kind}
          onStartAgain={
            hasScaffoldsInDocument
              ? () => setStartAgainFrom({ from: "banner", jobId: failedJob.id })
              : tryAgain
          }
          onTryAgain={tryFailedJobAgain}
          tryAgainDisabled={isWorking || modelWorkRefused}
        />
      )}
      <Worksheet isWorking={isWorking}>
        {renderWithheldNotice(null)}
        {renderSuggestionGroup(null)}
        <ResourceDocumentRenderer
          decorations={decorations}
          document={state.value.document}
        />
      </Worksheet>
    </WorkflowFrame>
  );
}
