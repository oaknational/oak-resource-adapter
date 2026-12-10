"use client";

import { useCallback, useId, type ReactNode, type RefObject } from "react";
import {
  OakButtonWithDropdown,
  OakFlex,
  OakHeading,
  OakIcon,
  OakP,
  OakSmallPrimaryButton,
  OakSmallSecondaryButton,
  OakSmallTertiaryInvertedButton,
  OakSpan,
} from "@oaknational/oak-components";

import { AiMenuAnchor, AiMenuButton } from "../../AiMenu.js";
import { VisibleLoadingSpinner } from "../../VisibleLoadingSpinner.js";
import { ActionRow } from "./styles.js";
import type { WorkflowStatus } from "./workflowStatus.js";

export function StatusLine({ status }: Readonly<{ status: WorkflowStatus }>) {
  return (
    <OakFlex $alignItems="flex-start" $gap="spacing-8">
      {status.tone === "working" && (
        <VisibleLoadingSpinner
          aria-hidden="true"
          data-testid="worksheet-scaffolding-loading-spinner"
        />
      )}
      {status.tone === "warning" && (
        <OakIcon $height="spacing-24" $width="spacing-24" iconName="warning" />
      )}
      <OakFlex $flexDirection="column" $gap="spacing-4">
        {status.title !== undefined && <OakP $font="body-2-bold">{status.title}</OakP>}
        <OakP $font="body-2">{status.message}</OakP>
      </OakFlex>
    </OakFlex>
  );
}

export type MoreOption = Readonly<{
  description: string;
  disabled: boolean;
  label: string;
  onSelect: () => void;
}>;

export function MoreOptionsMenu({
  align,
  options,
}: Readonly<{
  align: "end" | "start";
  options: readonly MoreOption[];
}>) {
  if (options.length === 0) return null;
  return (
    <AiMenuAnchor align={align} data-summary-control="more-options">
      <OakButtonWithDropdown
        buttonComponent={OakSmallTertiaryInvertedButton}
        dropdownProps={{ "aria-label": "More options", role: "menu" }}
        primaryActionIcon="chevron-down"
        primaryActionText="More options"
      >
        {options.map(({ description, disabled, label, onSelect }) => (
          <AiMenuButton disabled={disabled} key={label} onSelect={onSelect}>
            <OakFlex $flexDirection="column" $gap="spacing-4">
              <OakSpan $font="body-2-bold">{label}</OakSpan>
              <OakSpan $font="body-3">{description}</OakSpan>
            </OakFlex>
          </AiMenuButton>
        ))}
      </OakButtonWithDropdown>
    </AiMenuAnchor>
  );
}

export function StartAgainConfirmation({
  message,
  onCancel,
  onConfirm,
}: Readonly<{ message: string; onCancel: () => void; onConfirm: () => void }>) {
  const titleId = useId();
  const messageId = useId();
  const focusOnMount = useCallback((node: HTMLDivElement | null) => {
    node?.focus();
  }, []);

  return (
    <OakFlex
      $background="bg-decorative4-very-subdued"
      $ba="border-solid-m"
      $borderColor="border-error"
      $borderRadius="border-radius-m"
      $flexDirection="column"
      $gap="spacing-12"
      $pa="spacing-16"
      aria-describedby={messageId}
      aria-labelledby={titleId}
      ref={focusOnMount}
      role="group"
      tabIndex={-1}
    >
      <OakFlex $flexDirection="column" $gap="spacing-4">
        <OakP $font="body-2-bold" id={titleId}>
          Start again?
        </OakP>
        <OakP $font="body-2" id={messageId}>
          {message} You can&apos;t undo this.
        </OakP>
      </OakFlex>
      <ActionRow>
        <OakSmallPrimaryButton onClick={onConfirm}>
          Yes, start again
        </OakSmallPrimaryButton>
        <OakSmallSecondaryButton onClick={onCancel}>
          Keep my scaffolds
        </OakSmallSecondaryButton>
      </ActionRow>
    </OakFlex>
  );
}

export function SummaryPanel({
  bar,
  confirmation,
  download,
  focusRef,
  heading,
  moreOptions,
  panelRef,
  status,
}: Readonly<{
  /** Takes over from the panel once it scrolls out of view. */
  bar: ReactNode;
  confirmation: ReactNode;
  download: ReactNode;
  focusRef: RefObject<HTMLDivElement | null> | undefined;
  heading: string;
  moreOptions: ReactNode;
  panelRef: RefObject<HTMLDivElement | null>;
  status: WorkflowStatus | null;
}>) {
  return (
    <OakFlex
      $background="bg-decorative3-very-subdued"
      $ba="border-solid-m"
      $borderColor="border-decorative3-stronger"
      $borderRadius="border-radius-m2"
      $flexDirection="column"
      $gap="spacing-16"
      $pa="spacing-24"
      $position="relative"
      data-testid="worksheet-scaffolding-summary"
      ref={(node: HTMLDivElement | null) => {
        panelRef.current = node;
        if (focusRef) focusRef.current = node;
      }}
      tabIndex={-1}
    >
      <OakHeading $font="heading-6" tag="h3">
        {heading}
      </OakHeading>
      {status !== null && <StatusLine status={status} />}
      {download}
      {confirmation ??
        (moreOptions !== null && (
          <OakFlex
            $bt="border-solid-s"
            $borderColor="border-decorative3-stronger"
            $pt="spacing-8"
          >
            {moreOptions}
          </OakFlex>
        ))}
      {bar}
    </OakFlex>
  );
}
