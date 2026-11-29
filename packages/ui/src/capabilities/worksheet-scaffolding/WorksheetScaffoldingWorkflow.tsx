"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import {
  OakBox,
  OakFlex,
  OakInlineBanner,
  OakPrimaryButton,
  OakSecondaryButton,
  OakSmallSecondaryButton,
} from "@oaknational/oak-components";
import {
  contributionIdOf,
  contributionIdsInDocument,
  type ResourceDocument,
  type ResourceNode,
} from "@oaknational/resource-document";

import { AllowanceNotice } from "../../AllowanceNotice.js";
import { rememberOnboardingTrip } from "../../onboardingTrip.js";
import { ResourceAdapterUnavailableMessage } from "../../ResourceAdapterErrorBoundary.js";
import { ResourceDocumentRenderer } from "../../resource-document/ResourceDocumentRenderer.js";
import type { TrackAnalyticsEvent } from "../../analytics.js";
import type {
  GetToken,
  LessonContext,
  ResourceAdapterErrorHandler,
} from "../../publicTypes.js";
import { LoadingScreen } from "./LoadingScreen.js";
import {
  PendingReviewControls,
  ScaffoldingSuggestion,
} from "./PendingReviewControls.js";
import { ResumeChoice } from "./ResumeChoice.js";
import {
  QuestionCard,
  ScaffoldProgress,
  SuggestionGroup,
  groupSuggestionsByTarget,
} from "./SuggestionGroup.js";
import { ActionRow } from "./styles.js";
import { SummaryAction, SummaryPanel } from "./SummaryPanel.js";
import { useWorksheetScaffolding } from "./useWorksheetScaffolding.js";
import { ViewHeader } from "./ViewHeader.js";
import { WithheldScaffoldNotice } from "./WithheldScaffoldNotice.js";
import { WorksheetDownload } from "./WorksheetDownload.js";
import {
  StickyWorkflowStatus,
  WorkflowFrame,
  WorkflowStatusBanner,
} from "./WorkflowStatusBanner.js";
import {
  downloadAvailability,
  jobIsBusy,
  suggestionGenerationIsBusy,
  type ReadyWorkflow,
  type WorkflowState,
  worksheetWasRefreshed,
} from "./workflowState.js";
import {
  FAILURE_TITLES,
  LOADING_STATUS,
  NEEDS_SETUP_STATUS,
  PREPARING_SCAFFOLDS_STATUS,
  failureMessage,
  foundNoScaffolds,
  readyStatus,
} from "./workflowStatus.js";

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

function withoutLearningObjective(resource: ResourceDocument): ResourceDocument {
  return {
    ...resource,
    content: resource.content.filter(
      (node) => !(node.type === "callout" && node.role === "learning-objective"),
    ),
  };
}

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

function frameInQuestionCard(children: ReactNode) {
  return <QuestionCard>{children}</QuestionCard>;
}

function PendingScaffoldFrame({
  children,
  isRetryingReview,
  reviewControls,
}: Readonly<{
  children: ReactNode;
  isRetryingReview: boolean;
  reviewControls: ReactNode;
}>) {
  const focusAfter = useFocusAfterLoadingScreen(isRetryingReview);

  return (
    <OakBox ref={focusAfter.frame} tabIndex={-1}>
      <ScaffoldProgress isWorking={isRetryingReview} />
      {!isRetryingReview && (
        <ScaffoldingSuggestion>
          {children}
          {reviewControls}
        </ScaffoldingSuggestion>
      )}
    </OakBox>
  );
}

function frameContributionContent(
  {
    isRetryingReview,
    pendingReview,
    reviewControls,
    removeControl,
  }: Readonly<{
    isRetryingReview: boolean;
    pendingReview: boolean;
    reviewControls: ReactNode;
    removeControl: ReactNode;
  }>,
  children: ReactNode,
) {
  return pendingReview ? (
    <PendingScaffoldFrame
      isRetryingReview={isRetryingReview}
      reviewControls={reviewControls}
    >
      {children}
    </PendingScaffoldFrame>
  ) : (
    <OakFlex $flexDirection="column" $gap="spacing-24">
      {children}
      <ActionRow>{removeControl}</ActionRow>
    </OakFlex>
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
    if (
      wasShowing.current &&
      !showing &&
      !frame.current?.contains(document.activeElement)
    ) {
      (target.current ?? frame.current)?.focus();
    }
    wasShowing.current = showing;
  }, [showing]);
  return { frame, target };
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
  }: Pick<
    ReturnType<typeof useWorksheetScaffolding>,
    "retryAttempt" | "retrySuggestions"
  >,
): (() => void) | null {
  if (canRetrySuggestions) {
    return () => retrySuggestions("try_again_button");
  }
  const attemptId = hasPendingReview ? undefined : failedJob?.attemptId;
  return attemptId === undefined ? null : () => retryAttempt(attemptId);
}

export function WorksheetScaffoldingWorkflow(props: WorksheetScaffoldingWorkflowProps) {
  const workflow = useWorksheetScaffolding(props);
  const { state } = workflow;

  if (state.status === "idle") {
    return null;
  }

  const showsLoadingScreen =
    state.status === "loading" ||
    (state.status === "ready" && suggestionGenerationIsBusy(state.value));

  // The header toggles inside one wrapper: remounting WorkflowContent when
  // loading ends would lose the focus that useFocusAfterLoadingScreen restores.
  return (
    <OakFlex $flexDirection="column" $gap="spacing-32" $flexGrow={1}>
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
  workflow: ReturnType<typeof useWorksheetScaffolding>;
}>) {
  const { confirmSpend, resume, startFresh, state, tryAgain } = workflow;
  const focusAfter = useFocusAfterLoadingScreen(showsLoadingScreen);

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

  return renderReadyWorkflow({ focusAfter, state, workflow, workflowProps });
}

/**
 * A render function rather than a component: WorkflowFrame must stay the same
 * element as the loading screen's, or its status region remounts.
 */
function renderReadyWorkflow({
  focusAfter,
  state,
  workflow,
  workflowProps,
}: Readonly<{
  focusAfter: ReturnType<typeof useFocusAfterLoadingScreen>;
  state: ReadyWorkflow;
  workflow: ReturnType<typeof useWorksheetScaffolding>;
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
  const addedCount = contributionIdsInDocument(state.value.document).length;
  const suggestedCount = listedSuggestions.length;
  const status = readyStatus(
    state.value,
    suggestedCount,
    addedCount,
    applyingSuggestion !== null,
  );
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

  const renderWithheldNotice = (targetBlockId: string | null) =>
    withheld?.targetBlockId !== targetBlockId ? null : (
      <WithheldScaffoldNotice
        disabled={isWorking || modelWorkRefused}
        keepsEarlierVersion={pendingReview !== null}
        key={withheld.attemptId}
        onTryAgain={() => retryAttempt(withheld.attemptId)}
        safetyResult={withheld.safetyResult}
      />
    );

  const reviewControls = pendingReview !== null && (
    <PendingReviewControls
      contentGuidance={pendingReview.contentGuidance}
      disabled={isWorking}
      onAccept={acceptReview}
      onRetry={retryTransformationReview}
      onUndo={undoReview}
      reason={pendingReview.reason}
      retryDisabled={modelWorkRefused}
    />
  );
  const isRetryingReview =
    state.value.job?.kind === "transformations.retry" && jobIsBusy(state.value);
  const removeControl = (contributionId: string) => (
    <OakSmallSecondaryButton
      // Removal waits for the pending scaffold to be accepted or undone.
      disabled={isWorking || pendingReview !== null}
      iconName="trash"
      onClick={() => removeContribution(contributionId)}
    >
      Remove scaffold
    </OakSmallSecondaryButton>
  );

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
          isRetryingReview,
          pendingReview: pendingReview?.contributionId === contributionId,
          reviewControls,
          removeControl: removeControl(contributionId),
        },
        children,
      ),
    frameNode: (node: ResourceNode) =>
      node.type === "question" && contributionIdOf(node.extensions) === undefined
        ? frameInQuestionCard
        : undefined,
  };

  const hasScaffoldsInDocument = addedCount > 0;
  const hasSuggestedScaffolds = suggestedCount > 0;
  const noScaffoldsFound = foundNoScaffolds(state.value, suggestedCount);

  const canAskForNewSuggestions =
    pendingReview === null &&
    !modelWorkRefused &&
    (hasScaffoldsInDocument || hasSuggestedScaffolds || noScaffoldsFound);
  const showActions =
    (canAskForNewSuggestions || hasScaffoldsInDocument) && failedJob === undefined;

  const canRetryFailedSuggestions =
    failedJob?.kind === "suggestions.generate" &&
    hasScaffoldsInDocument &&
    pendingReview === null;
  const tryFailedJobAgain = failedJobRetry(
    failedJob,
    {
      canRetrySuggestions: canRetryFailedSuggestions,
      hasPendingReview: pendingReview !== null,
    },
    workflow,
  );

  return (
    <WorkflowFrame frameRef={focusAfter.frame} status={status}>
      <SummaryPanel
        actions={
          showActions ? (
            <>
              {hasScaffoldsInDocument && (
                <SummaryAction
                  disabled={isWorking}
                  iconName="retake"
                  onClick={() =>
                    startFresh(state.value.adaptationId, "remove_all_scaffolds_button")
                  }
                >
                  Start again
                </SummaryAction>
              )}
              {canAskForNewSuggestions && (
                <SummaryAction
                  disabled={isWorking}
                  iconName="ai"
                  onClick={() => retrySuggestions("generate_new_suggestions_button")}
                >
                  New suggestions
                </SummaryAction>
              )}
            </>
          ) : null
        }
        download={
          <WorksheetDownload
            apiBaseUrl={workflowProps.apiBaseUrl}
            getToken={workflowProps.getToken}
            adaptationId={state.value.adaptationId}
            resourceDocumentId={state.value.resourceDocumentId}
            availability={downloadAvailability(state)}
            onRefresh={refresh}
            worksheetWasRefreshed={worksheetWasRefreshed(state)}
            onError={workflowProps.onError}
            track={workflowProps.track}
          />
        }
        focusRef={
          status !== null && failedJob === undefined ? focusAfter.target : undefined
        }
        heading={workflowProps.capabilityLabel}
        status={status}
      />
      {failedJob !== undefined && (
        <StickyWorkflowStatus
          aria-atomic="true"
          ref={focusAfter.target}
          role="alert"
          tabIndex={-1}
        >
          <OakInlineBanner
            isOpen
            cta={
              <ActionRow>
                {tryFailedJobAgain !== null && (
                  <OakSecondaryButton
                    disabled={isWorking || modelWorkRefused}
                    onClick={tryFailedJobAgain}
                  >
                    Try again
                  </OakSecondaryButton>
                )}
                <OakSecondaryButton onClick={tryAgain}>Start again</OakSecondaryButton>
              </ActionRow>
            }
            message={failureMessage(failedJob.kind, {
              canTryAgain: tryFailedJobAgain !== null,
              hasPendingReview: pendingReview !== null,
            })}
            title={FAILURE_TITLES[failedJob.kind]}
            titleTag="h3"
            type="error"
            variant="regular"
          />
        </StickyWorkflowStatus>
      )}
      {renderWithheldNotice(null)}
      {renderSuggestionGroup(null)}
      <ResourceDocumentRenderer
        decorations={decorations}
        document={withoutLearningObjective(state.value.document)}
      />
    </WorkflowFrame>
  );
}
