"use client";

import { OakFlex, OakSmallTertiaryInvertedButton } from "@oaknational/oak-components";

export function ViewHeader({
  onBackToLesson,
}: Readonly<{ onBackToLesson: () => void }>) {
  return (
    <OakFlex>
      <OakSmallTertiaryInvertedButton
        $font="body-3"
        element="button"
        iconName="chevron-left"
        onClick={onBackToLesson}
      >
        Back to lesson
      </OakSmallTertiaryInvertedButton>
    </OakFlex>
  );
}
