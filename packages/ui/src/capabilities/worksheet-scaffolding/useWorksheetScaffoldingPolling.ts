"use client";

import { useEffect, useRef, useState } from "react";
import type { WorksheetScaffoldingState } from "@oaknational/resource-adapter-contracts/internal";

const FIRST_POLL_DELAY_MS = 100;
const QUICK_POLL_WINDOW_MS = 10_000;
const QUICK_POLL_MAX_DELAY_MS = 750;
const MAX_POLL_DELAY_MS = 8_000;

/**
 * Doubles from the first delay. The cap is 750ms for a job's first ten seconds,
 * so a removal or dismissal is noticed promptly, then 8s: a model run takes many
 * seconds and gains nothing from being asked more often.
 */
function pollDelay(previous: number | null, elapsedMs: number): number {
  if (previous === null) {
    return FIRST_POLL_DELAY_MS;
  }
  const cap =
    elapsedMs < QUICK_POLL_WINDOW_MS ? QUICK_POLL_MAX_DELAY_MS : MAX_POLL_DELAY_MS;
  return Math.min(previous * 2, cap);
}

/** Callbacks must be stable: a new one restarts the timer. */
export function useWorksheetScaffoldingPolling({
  adaptationId,
  jobId,
  fetchState,
  onFetched,
  onFailed,
}: Readonly<{
  adaptationId: string | null;
  jobId: string | null;
  fetchState: (adaptationId: string) => Promise<WorksheetScaffoldingState>;
  onFetched: (value: WorksheetScaffoldingState) => void;
  onFailed: (error: unknown) => void;
}>) {
  const [pollCount, setPollCount] = useState(0);
  const scheduleRef = useRef<{
    delay: number;
    jobId: string | null;
    since: number;
  } | null>(null);

  useEffect(() => {
    if (adaptationId === null) {
      return;
    }
    // Each job escalates from scratch, or the next one would inherit the last
    // one's cadence and take seconds to notice a change that already happened.
    const now = Date.now();
    const current = scheduleRef.current?.jobId === jobId ? scheduleRef.current : null;
    const delay = pollDelay(
      current?.delay ?? null,
      current === null ? 0 : now - current.since,
    );
    scheduleRef.current = { delay, jobId, since: current?.since ?? now };
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetchState(adaptationId).then(
        (value) => {
          if (!cancelled) {
            onFetched(value);
            setPollCount((count) => count + 1);
          }
        },
        (error: unknown) => {
          if (!cancelled) {
            onFailed(error);
          }
        },
      );
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [adaptationId, fetchState, jobId, onFailed, onFetched, pollCount]);
}
