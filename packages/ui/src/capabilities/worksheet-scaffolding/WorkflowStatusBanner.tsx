"use client";

import type { ReactNode, RefObject } from "react";
import {
  OakFlex,
  OakHeading,
  OakInlineBanner,
  OakP,
  OakScreenReader,
  parseColor,
} from "@oaknational/oak-components";
import { styled } from "styled-components";

import { stickySlotOffset, useStickyBelowSlot } from "../../StickySlot.js";
import { VisibleLoadingSpinner } from "../../VisibleLoadingSpinner.js";
import type { WorkflowStatus } from "./workflowStatus.js";

const StickyArea = styled.div`
  position: sticky;
  top: ${stickySlotOffset};
  z-index: 1;
  display: grid;
  gap: 0.5rem;
  background: ${parseColor("bg-primary")};
`;

/** Sticks below the summary bar, and counts in the space the dialog keeps clear for focus. */
export function StickyWorkflowStatus({ children }: Readonly<{ children: ReactNode }>) {
  return <StickyArea ref={useStickyBelowSlot()}>{children}</StickyArea>;
}

export const WorkflowAlert = styled.div`
  &:focus {
    outline: none;
  }
`;

function WorkflowAnnouncement({ status }: Readonly<{ status: WorkflowStatus | null }>) {
  return (
    <OakScreenReader
      aria-label="Worksheet status"
      aria-atomic="true"
      aria-live="polite"
      role="status"
    >
      {status === null
        ? ""
        : [status.title, status.message]
            .filter((part) => part !== undefined)
            .join(". ")}
    </OakScreenReader>
  );
}

/**
 * A region mounted alongside its own text is announced unreliably, whereas changing
 * the text of a mounted region is not. Every workflow state renders through this
 * frame, so the region keeps its place in the tree as the state changes.
 */
export function WorkflowFrame({
  children,
  frameRef,
  status,
}: Readonly<{
  children: ReactNode;
  /** Takes focus when the view that held it goes and the next one names no target. */
  frameRef?: RefObject<HTMLDivElement | null>;
  status: WorkflowStatus | null;
}>) {
  return (
    <OakFlex
      $flexDirection="column"
      $gap="spacing-32"
      data-testid="worksheet-scaffolding-workflow"
      // oak-components types its ref against React 18, which rejects a React 19 ref object.
      ref={(node: HTMLDivElement | null) => {
        if (frameRef) frameRef.current = node;
      }}
      tabIndex={-1}
    >
      <WorkflowAnnouncement status={status} />
      {children}
    </OakFlex>
  );
}

function LoadingStatusBanner({
  message,
  title,
}: Readonly<{ message: string; title: string }>) {
  return (
    <OakFlex
      $alignItems="flex-start"
      $background="bg-decorative3-very-subdued"
      $ba="border-solid-s"
      $borderColor="border-decorative3"
      $borderRadius="border-radius-m"
      $gap="spacing-12"
      $pa="spacing-16"
    >
      <OakFlex
        $alignItems="center"
        $flexShrink={0}
        $height="spacing-32"
        $justifyContent="center"
        $width="spacing-32"
        aria-hidden="true"
      >
        <VisibleLoadingSpinner data-testid="worksheet-scaffolding-loading-spinner" />
      </OakFlex>
      <OakFlex $flexDirection="column" $gap="spacing-4" $width="100%">
        <OakHeading $font="heading-7" tag="h3">
          {title}
        </OakHeading>
        <OakP $font="body-2">{message}</OakP>
      </OakFlex>
    </OakFlex>
  );
}

export function WorkflowStatusBanner({
  cta,
  status,
}: Readonly<{ cta: ReactNode; status: WorkflowStatus }>) {
  if (status.tone === "working") {
    return (
      <LoadingStatusBanner message={status.message} title={status.title ?? "Working"} />
    );
  }

  return (
    <OakInlineBanner
      isOpen
      cta={cta}
      icon="ai"
      message={status.message}
      {...(status.title === undefined ? {} : { title: status.title })}
      titleTag="h3"
      type={status.tone}
      variant="regular"
    />
  );
}
