"use client";

import { useId, useState, type ReactNode } from "react";
import {
  OakFlex,
  OakLink,
  OakP,
  OakScreenReader,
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

function ScaffoldTitle({
  name,
  tag,
}: Readonly<{ name: string | undefined; tag: ReactNode }>) {
  return (
    <OakFlex $alignItems="center" $flexWrap="wrap" $gap="spacing-12">
      {tag}
      {name !== undefined && <OakP $font="body-2-bold">{name}</OakP>}
    </OakFlex>
  );
}

export function ScaffoldingSuggestion({
  children,
  name,
}: Readonly<{ children: ReactNode; name: string | undefined }>) {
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
      <ScaffoldTitle
        name={name}
        tag={
          <OakTagFunctional
            $background="bg-decorative3-main"
            $borderRadius="border-radius-s"
            label="Suggested by Aila"
            useSpan
          />
        }
      />
      {children}
    </OakFlex>
  );
}

export function AddedScaffold({
  children,
  disabled,
  frameRef,
  name,
  onRemove,
}: Readonly<{
  children: ReactNode;
  disabled: boolean;
  frameRef: (node: HTMLDivElement | null) => void;
  name: string | undefined;
  onRemove: () => void;
}>) {
  return (
    <OakFlex
      $background="bg-decorative1-very-subdued"
      $ba="border-solid-s"
      $borderColor="border-success"
      $borderRadius="border-radius-m2"
      $flexDirection="column"
      $gap="spacing-24"
      $pa="spacing-16"
      ref={frameRef}
      tabIndex={-1}
    >
      <ScaffoldTitle
        name={name}
        tag={
          <OakTagFunctional
            $background="bg-decorative1-main"
            $borderRadius="border-radius-s"
            label="Added to worksheet"
            useSpan
          />
        }
      />
      {children}
      <OakFlex>
        <OakLink
          $font="body-3"
          disabled={disabled}
          element="button"
          onClick={onRemove}
          type="button"
        >
          Remove<OakScreenReader> scaffold</OakScreenReader>
        </OakLink>
      </OakFlex>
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
          <strong>Guidance required:</strong> This content may require additional
          consideration before delivery.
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
        <OakSmallPrimaryButton disabled={disabled} iconName="tick" onClick={onAccept}>
          Add to worksheet
        </OakSmallPrimaryButton>
        <OakSmallSecondaryButton
          disabled={disabled || retryDisabled}
          iconName="retake"
          onClick={onRetry}
        >
          Try another
        </OakSmallSecondaryButton>
        <OakSmallSecondaryButton
          disabled={disabled}
          iconName="arrow-left"
          onClick={onUndo}
        >
          Undo
        </OakSmallSecondaryButton>
      </ActionRow>
    </OakFlex>
  );
}
