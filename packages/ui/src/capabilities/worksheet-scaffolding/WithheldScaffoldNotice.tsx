"use client";

import { OakSmallSecondaryButton } from "@oaknational/oak-components";

import type { WithheldSafetyResult } from "@oaknational/resource-adapter-contracts/internal";

import { ScaffoldNotice, type ScaffoldNoticeTone } from "./ScaffoldNotice.js";
import { ActionRow } from "./styles.js";
import { SCAFFOLD_UNAVAILABLE_TITLE } from "./workflowStatus.js";

const RESULTS: Readonly<
  Record<WithheldSafetyResult, Readonly<{ reason: string; tone: ScaffoldNoticeTone }>>
> = {
  "highly-sensitive": {
    reason: "This content may cover a highly sensitive topic.",
    tone: "sensitive",
  },
  toxic: {
    reason: "This content may not be suitable for use in the classroom.",
    tone: "error",
  },
};

/** It sits inside the worksheet's own heading outline, so its title is not a heading. */
export function WithheldScaffoldNotice({
  disabled,
  keepsEarlierVersion,
  onTryAgain,
  safetyResult,
}: Readonly<{
  disabled: boolean;
  /** A retry was withheld, so the scaffold awaiting review is still the earlier one. */
  keepsEarlierVersion: boolean;
  onTryAgain: () => void;
  safetyResult: WithheldSafetyResult;
}>) {
  const { reason, tone } = RESULTS[safetyResult];
  return (
    <div aria-atomic="true" role="alert">
      <ScaffoldNotice
        actions={
          keepsEarlierVersion ? undefined : (
            <ActionRow>
              <OakSmallSecondaryButton
                disabled={disabled}
                iconName="retake"
                onClick={onTryAgain}
              >
                Try again
              </OakSmallSecondaryButton>
            </ActionRow>
          )
        }
        leadIn={SCAFFOLD_UNAVAILABLE_TITLE}
        message={
          keepsEarlierVersion
            ? `${reason} Your earlier version is still here for you to review.`
            : `${reason} Choose another suggestion, or try again.`
        }
        tone={tone}
      />
    </div>
  );
}
