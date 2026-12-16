"use client";

import { OakFlex, OakIcon, OakSpan } from "@oaknational/oak-components";

export function WorksheetHeader() {
  return (
    <OakFlex
      $alignItems="center"
      $gap="spacing-8"
      $justifyContent="flex-end"
      aria-hidden
    >
      <OakIcon iconHeight="spacing-48" iconName="worksheet" iconWidth="spacing-48" />
      <OakSpan $font="body-3-bold">Worksheet</OakSpan>
    </OakFlex>
  );
}
