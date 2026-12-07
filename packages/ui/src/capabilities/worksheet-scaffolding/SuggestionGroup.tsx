"use client";

import { useCallback, type ReactNode } from "react";
import {
  OakBox,
  OakFlex,
  OakLI,
  OakLink,
  OakLoadingSpinner,
  OakP,
  OakSmallSecondaryButton,
  OakUL,
} from "@oaknational/oak-components";
import type { WorksheetScaffoldingState } from "@oaknational/resource-adapter-contracts/internal";

type ScaffoldSuggestion = WorksheetScaffoldingState["suggestions"][number];

export function QuestionCard({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <OakFlex
      $background="bg-primary"
      $ba="border-solid-s"
      $borderColor="border-neutral-lighter"
      $borderRadius="border-radius-m2"
      $flexDirection="column"
      $pa="spacing-20"
    >
      {children}
    </OakFlex>
  );
}

export function groupSuggestionsByTarget(
  suggestions: WorksheetScaffoldingState["suggestions"],
): Map<ScaffoldSuggestion["targetBlockId"], ScaffoldSuggestion[]> {
  const grouped = new Map<ScaffoldSuggestion["targetBlockId"], ScaffoldSuggestion[]>();

  for (const suggestion of suggestions) {
    const existing = grouped.get(suggestion.targetBlockId);
    if (existing === undefined) {
      grouped.set(suggestion.targetBlockId, [suggestion]);
    } else {
      existing.push(suggestion);
    }
  }

  return grouped;
}

type ScaffoldOption = Readonly<{
  key: string;
  label: string;
  params: ScaffoldSuggestion["params"] | undefined;
  suggestionId: string;
}>;

function scaffoldOptionsFor(suggestion: ScaffoldSuggestion): ScaffoldOption[] {
  const [choice] = suggestion.inputs ?? [];

  if (choice === undefined) {
    return [
      {
        key: suggestion.id,
        label: suggestion.label,
        params: undefined,
        suggestionId: suggestion.id,
      },
    ];
  }

  return choice.options.map((option) => ({
    key: `${suggestion.id}:${option.value}`,
    label: option.label,
    params: { ...suggestion.params, [choice.id]: option.value },
    suggestionId: suggestion.id,
  }));
}

// Kept mounted so screen readers announce the progress it gains. Starting work
// removes the control that was clicked, so focus moves to the progress marker.
export function ScaffoldProgress({ isWorking }: Readonly<{ isWorking: boolean }>) {
  const focusOnMount = useCallback((node: HTMLDivElement | null) => {
    node?.focus();
  }, []);

  return (
    <OakBox role="status">
      {isWorking && (
        <OakFlex $alignItems="center" $gap="spacing-8" ref={focusOnMount} tabIndex={-1}>
          <OakFlex $alignItems="center" $justifyContent="center" $width="spacing-24">
            <OakLoadingSpinner
              $width="spacing-20"
              aria-hidden="true"
              data-testid="worksheet-scaffolding-local-spinner"
            />
          </OakFlex>
          <OakP $font="body-3">Working on it&hellip;</OakP>
        </OakFlex>
      )}
    </OakBox>
  );
}

export function SuggestionGroup({
  applyDisabled,
  applyingSuggestionId,
  disabled,
  onApply,
  onDismiss,
  suggestions,
}: Readonly<{
  applyDisabled: boolean;
  applyingSuggestionId: string | null;
  disabled: boolean;
  onApply: (suggestionId: string, params: ScaffoldOption["params"]) => void;
  onDismiss: () => void;
  suggestions: readonly ScaffoldSuggestion[];
}>) {
  const isApplyingHere = suggestions.some(({ id }) => id === applyingSuggestionId);
  return (
    <OakBox aria-label="Suggested scaffolds" role="group">
      <ScaffoldProgress isWorking={isApplyingHere} />
      {!isApplyingHere && (
        <OakUL
          $alignItems="center"
          $display="flex"
          $flexWrap="wrap"
          $gap="spacing-8"
          $reset
        >
          {suggestions.flatMap(scaffoldOptionsFor).map((option) => (
            <OakLI key={option.key}>
              <OakSmallSecondaryButton
                disabled={disabled || applyDisabled}
                iconName="ai"
                onClick={() => onApply(option.suggestionId, option.params)}
              >
                {option.label}
              </OakSmallSecondaryButton>
            </OakLI>
          ))}
          <OakLI>
            <OakLink
              $font="body-3"
              color="text-subdued"
              disabled={disabled}
              element="button"
              iconName="cross"
              onClick={onDismiss}
              type="button"
              variant="secondary"
            >
              No scaffold required
            </OakLink>
          </OakLI>
        </OakUL>
      )}
    </OakBox>
  );
}
