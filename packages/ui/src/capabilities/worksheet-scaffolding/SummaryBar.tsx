"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  OakFlex,
  OakGrid,
  OakGridArea,
  getBreakpoint,
  parseColor,
} from "@oaknational/oak-components";
import { styled } from "styled-components";

import { StickyToDialog } from "../../StickySlot.js";

/** Marks a control the panel and the bar both have, so focus can pass between them. */
export const SUMMARY_CONTROL = "data-summary-control";

// Covers the whole panel. A marker any smaller can jump from below the view to
// above it in one scroll without ever intersecting, so its observer never fires.
const PanelArea = styled.div`
  position: absolute;
  inset: 0;
  pointer-events: none;
`;

const Bar = styled.div`
  background: ${parseColor("bg-decorative3-very-subdued")};
  border-bottom: 1px solid ${parseColor("border-decorative3-stronger")};

  @media (width < ${getBreakpoint("small")}px) {
    /* Anchor the dropdown to the bar's controls row so it fits even when the buttons wrap. */
    [data-summary-control="download"] section {
      position: static;
    }

    [data-summary-control="download"] [role="menu"] {
      inset: 100% 0 auto auto;
      max-width: 100%;
    }
  }
`;

/**
 * Removing the focused bar control would drop focus to the dialog's first
 * control, Back to lesson, so focus moves to the panel's matching control first.
 */
function moveFocusToPanel(bar: HTMLElement | null, panel: HTMLElement | null) {
  const active = document.activeElement;
  if (bar === null || panel === null || !bar.contains(active)) return;
  const control = active
    ?.closest(`[${SUMMARY_CONTROL}]`)
    ?.getAttribute(SUMMARY_CONTROL);
  const counterpart =
    control === undefined || control === null
      ? null
      : panel.querySelector<HTMLElement>(
          `[${SUMMARY_CONTROL}="${control}"] button:not([disabled])`,
        );
  (counterpart ?? panel).focus();
}

/**
 * Rendered inside the summary panel. Once the panel scrolls away, its contents
 * pin across the top of the dialog, lined up with the worksheet column.
 */
export function SummaryBar({ children }: Readonly<{ children: ReactNode }>) {
  const [panelArea, setPanelArea] = useState<HTMLDivElement | null>(null);
  const [scrolledPast, setScrolledPast] = useState(false);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (panelArea === null) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry === undefined) return;
      const viewportHeight = entry.rootBounds?.height ?? window.innerHeight;
      const past =
        !entry.isIntersecting && entry.boundingClientRect.top < viewportHeight / 2;
      if (!past) moveFocusToPanel(bar.current, panelArea.parentElement);
      setScrolledPast(past);
    });
    observer.observe(panelArea);
    return () => observer.disconnect();
  }, [panelArea]);

  return (
    <>
      <PanelArea aria-hidden="true" ref={setPanelArea} />
      {scrolledPast && (
        <StickyToDialog>
          <Bar data-testid="worksheet-scaffolding-bar" ref={bar}>
            <OakGrid $ph={["spacing-24", "spacing-64", "spacing-64"]} $pv="spacing-8">
              <OakGridArea
                $colSpan={[12, 12, 8]}
                $colStart={[1, 1, 3]}
                $minWidth="spacing-0"
              >
                <OakFlex
                  $alignItems="center"
                  $columnGap="spacing-16"
                  $flexWrap="wrap"
                  $position={["relative", "static"]}
                  $rowGap="spacing-8"
                >
                  {children}
                </OakFlex>
              </OakGridArea>
            </OakGrid>
          </Bar>
        </StickyToDialog>
      )}
    </>
  );
}
