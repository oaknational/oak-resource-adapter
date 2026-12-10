"use client";

import { useId, type ReactNode } from "react";
import {
  OakButtonWithDropdown,
  OakFlex,
  OakLeftAlignedButton,
  OakScreenReader,
  OakSpan,
  getBreakpoint,
  useDropdownContext,
  type OakIconName,
} from "@oaknational/oak-components";
import { styled } from "styled-components";

/** A placeholder until the real page exists. */
export const ABOUT_OAKS_AI_URL = "https://www.oaknationalacademy.com/ai";

// The dropdown sizes to its anchor, which is only as wide as the button. On a
// narrow screen a bar wraps the button to the left, so the menu opens rightwards.
const MenuAnchor = styled.div<{ $align: "end" | "start" }>`
  [role="menu"] {
    left: 0;
    max-width: min(20rem, calc(100vw - 3rem));
    width: max-content;
  }

  @media (min-width: ${getBreakpoint("small")}px) {
    [role="menu"] {
      ${({ $align }) => ($align === "end" ? "left: auto; right: 0;" : "")}
    }
  }
`;

/** Wraps an OakButtonWithDropdown opened inside the dialog. */
export function AiMenuAnchor({
  align,
  children,
  ...data
}: Readonly<
  { align: "end" | "start"; children: ReactNode } & Record<`data-${string}`, string>
>) {
  return (
    <MenuAnchor
      {...data}
      $align={align}
      // The dialog's focus lock closes the whole dialog on an Escape it sees
      // first, unless the event is marked handled; the dropdown closes either way.
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          event.currentTarget.querySelector('[aria-expanded="true"]') !== null
        ) {
          event.preventDefault();
        }
      }}
    >
      {children}
    </MenuAnchor>
  );
}

export function AiMenuSection({
  children,
  heading,
}: Readonly<{ children: ReactNode; heading: string }>) {
  const headingId = useId();
  return (
    <OakFlex
      aria-labelledby={headingId}
      $flexDirection="column"
      $gap="spacing-8"
      role="group"
    >
      <OakSpan
        aria-hidden="true"
        $color="text-subdued"
        $font="body-3"
        $ph="spacing-8"
        $pv="spacing-8"
        id={headingId}
      >
        {heading}
      </OakSpan>
      {children}
    </OakFlex>
  );
}

export function AiMenuButton({
  children,
  disabled,
  iconName,
  onSelect,
}: Readonly<{
  children: ReactNode;
  disabled?: boolean;
  iconName?: OakIconName;
  onSelect: () => void;
}>) {
  const { onClose } = useDropdownContext();
  return (
    <OakLeftAlignedButton
      disabled={disabled ?? false}
      element="button"
      {...(iconName === undefined ? {} : { iconName })}
      onClick={() => {
        onSelect();
        onClose();
      }}
      role="menuitem"
      width="100%"
    >
      {children}
    </OakLeftAlignedButton>
  );
}

export function AiMenuLink({
  children,
  href,
  onSelect,
}: Readonly<{
  children: ReactNode;
  href: string;
  onSelect?: (() => void) | undefined;
}>) {
  const { onClose } = useDropdownContext();
  return (
    <OakLeftAlignedButton
      element="a"
      href={href}
      iconName="external"
      isTrailingIcon
      onClick={() => {
        onSelect?.();
        onClose();
      }}
      rel="noopener noreferrer"
      role="menuitem"
      target="_blank"
      width="100%"
    >
      {children}
      <OakScreenReader> (opens in a new tab)</OakScreenReader>
    </OakLeftAlignedButton>
  );
}

export function LearnMoreSection({
  onSelect,
}: Readonly<{ onSelect?: (() => void) | undefined }>) {
  return (
    <>
      <OakButtonWithDropdown.Divider />
      <AiMenuSection heading="Learn more">
        <AiMenuLink href={ABOUT_OAKS_AI_URL} onSelect={onSelect}>
          About Oak&apos;s AI
        </AiMenuLink>
      </AiMenuSection>
    </>
  );
}
