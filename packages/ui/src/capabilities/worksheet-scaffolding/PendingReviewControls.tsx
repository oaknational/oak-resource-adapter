"use client";

import { useId, useState, type ReactNode } from "react";
import {
  OakFlex,
  OakLink,
  OakP,
  OakSmallPrimaryButton,
  OakSmallSecondaryButton,
  OakTagFunctional,
} from "@oaknational/oak-components";
import { styled } from "styled-components";

import type { ContentGuidance } from "@oaknational/resource-adapter-contracts/internal";

import { ActionRow } from "./styles.js";

const ReviewDisclosure = styled(OakLink<"button">)`
  align-self: flex-start;

  && {
    text-decoration: none;
  }

  &&:hover {
    text-decoration: underline;
  }
`;

export function ScaffoldingSuggestion({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <OakFlex
      $background="bg-decorative3-very-subdued"
      $ba="border-solid-s"
      $borderColor="border-decorative3-stronger"
      $borderRadius="border-radius-m2"
      $flexDirection="column"
      $gap="spacing-32"
      $pa="spacing-16"
    >
      <OakTagFunctional
        $alignSelf="flex-start"
        $background="bg-decorative3-main"
        $borderRadius="border-radius-s"
        label="Scaffolding suggestion"
        useSpan
      />
      {children}
    </OakFlex>
  );
}

export function PendingReviewControls({
  contentGuidance,
  disabled,
  onAccept,
  onRetry,
  onUndo,
  reason,
  retryDisabled,
}: Readonly<{
  contentGuidance: readonly ContentGuidance[];
  disabled: boolean;
  onAccept: () => void;
  onRetry: () => void;
  onUndo: () => void;
  reason: string;
  retryDisabled: boolean;
}>) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();

  return (
    <OakFlex $flexDirection="column" $gap="spacing-32">
      {contentGuidance.length > 0 && (
        <OakFlex
          $alignSelf="flex-start"
          $background="bg-decorative5-very-subdued"
          $ba="border-solid-s"
          $borderColor="border-decorative5-stronger"
          $borderRadius="border-radius-m2"
          $display="block"
          $ma="spacing-0"
          $ph="spacing-8"
          $pv="spacing-4"
          as="p"
        >
          <strong>Content guidance:</strong>{" "}
          {contentGuidance.map(({ label }) => label).join(", ")}
        </OakFlex>
      )}
      <OakFlex $flexDirection="column" $gap="spacing-8">
        <ReviewDisclosure
          $font="body-2-bold"
          aria-controls={panelId}
          aria-expanded={isOpen}
          element="button"
          iconName={isOpen ? "chevron-up" : "chevron-down"}
          isTrailingIcon
          onClick={() => setIsOpen((open) => !open)}
          type="button"
        >
          How this can support your pupils
        </ReviewDisclosure>
        <OakP hidden={!isOpen} id={panelId}>
          {reason}
        </OakP>
      </OakFlex>
      <ActionRow>
        <OakSmallSecondaryButton
          disabled={disabled}
          iconName="arrow-left"
          onClick={onUndo}
        >
          Undo
        </OakSmallSecondaryButton>
        <OakSmallSecondaryButton
          disabled={disabled || retryDisabled}
          iconName="retake"
          onClick={onRetry}
        >
          Retry
        </OakSmallSecondaryButton>
        <OakSmallPrimaryButton disabled={disabled} iconName="tick" onClick={onAccept}>
          Accept
        </OakSmallPrimaryButton>
      </ActionRow>
    </OakFlex>
  );
}
