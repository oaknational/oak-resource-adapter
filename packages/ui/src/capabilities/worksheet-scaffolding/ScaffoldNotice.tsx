"use client";

import type { ReactNode } from "react";
import { OakBox, OakFlex, type OakUiRoleToken } from "@oaknational/oak-components";
import { styled } from "styled-components";

export type ScaffoldNoticeTone = "error" | "guidance" | "sensitive";

const TONES = {
  error: { $background: "bg-incorrect", $borderColor: "border-error" },
  guidance: {
    $background: "bg-decorative5-very-subdued",
    $borderColor: "border-decorative5",
  },
  sensitive: {
    $background: "bg-decorative6-very-subdued",
    $borderColor: "border-decorative6-stronger",
  },
} as const satisfies Record<
  ScaffoldNoticeTone,
  Readonly<{ $background: OakUiRoleToken; $borderColor: OakUiRoleToken }>
>;

const LeadIn = styled.strong`
  display: inline;
  font: inherit;
  font-weight: 700;
  margin: 0;
`;

export function ScaffoldNotice({
  actions,
  leadIn,
  leadInTag,
  message,
  tone,
}: Readonly<{
  actions?: ReactNode;
  leadIn: string;
  /** A heading only for a notice outside the worksheet's own heading outline. */
  leadInTag?: "h3";
  message: string;
  tone: ScaffoldNoticeTone;
}>) {
  return (
    <OakFlex
      {...TONES[tone]}
      $ba="border-solid-s"
      $borderRadius="border-radius-s"
      $color="text-primary"
      $flexDirection="column"
      $gap="spacing-12"
      $ph="spacing-20"
      $pv="spacing-16"
    >
      <OakBox $font="body-3">
        <LeadIn as={leadInTag}>{leadIn}:</LeadIn> {message}
      </OakBox>
      {actions}
    </OakFlex>
  );
}
