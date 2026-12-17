// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorksheetScaffoldingState } from "@oaknational/resource-adapter-contracts/internal";

import { useWorksheetScaffoldingPolling } from "./useWorksheetScaffoldingPolling.js";

const fetched = { adaptationId: "adaptation-1" } as WorksheetScaffoldingState;

type Props = Readonly<{ adaptationId: string | null; jobId: string | null }>;

function renderPolling(fetchState = vi.fn(async () => fetched)) {
  const onFetched = vi.fn();
  const onFailed = vi.fn();
  const view = renderHook(
    ({ adaptationId, jobId }: Props) =>
      useWorksheetScaffoldingPolling({
        adaptationId,
        jobId,
        fetchState,
        onFetched,
        onFailed,
      }),
    { initialProps: { adaptationId: "adaptation-1", jobId: "job-1" } as Props },
  );
  return { ...view, fetchState, onFetched, onFailed };
}

async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useWorksheetScaffoldingPolling", () => {
  it("polls promptly, backs off, and starts promptly again for a new job", async () => {
    const { fetchState, rerender } = renderPolling();

    await advance(100);
    expect(fetchState).toHaveBeenCalledTimes(1);
    await advance(199);
    expect(fetchState).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchState).toHaveBeenCalledTimes(2);

    rerender({ adaptationId: "adaptation-1", jobId: "job-2" });
    await advance(100);
    expect(fetchState).toHaveBeenCalledTimes(3);
  });

  it("caps the delay while a long job runs", async () => {
    const { fetchState } = renderPolling();

    for (const delay of [100, 200, 400]) await advance(delay);
    expect(fetchState).toHaveBeenCalledTimes(3);
    await advance(749);
    expect(fetchState).toHaveBeenCalledTimes(3);
    await advance(1);
    expect(fetchState).toHaveBeenCalledTimes(4);
    await advance(750);
    expect(fetchState).toHaveBeenCalledTimes(5);
  });

  it("slows to one request every 8 seconds once a job has run for 10 seconds", async () => {
    const { fetchState, rerender } = renderPolling();
    const expectNextPollAfter = async (ms: number) => {
      const before = fetchState.mock.calls.length;
      await advance(ms - 1);
      expect(fetchState).toHaveBeenCalledTimes(before);
      await advance(1);
      expect(fetchState).toHaveBeenCalledTimes(before + 1);
    };

    // Each poll re-renders before the next timer exists, so step one poll at a time.
    const firstTenSeconds = [100, 200, 400, ...Array<number>(13).fill(750)];
    for (const delay of [...firstTenSeconds, 1_500, 3_000, 6_000, 8_000, 8_000]) {
      await expectNextPollAfter(delay);
    }

    rerender({ adaptationId: "adaptation-1", jobId: "job-2" });
    await expectNextPollAfter(100);
  });

  it("drops a response that lands after polling stops", async () => {
    const pending = Promise.withResolvers<WorksheetScaffoldingState>();
    const { onFetched, rerender } = renderPolling(vi.fn(() => pending.promise));

    await advance(100);
    rerender({ adaptationId: null, jobId: null });
    await act(async () => pending.resolve(fetched));

    expect(onFetched).not.toHaveBeenCalled();
  });

  it("reports a failed poll", async () => {
    const error = new Error("poll failed");
    const { onFailed } = renderPolling(vi.fn(async () => Promise.reject(error)));

    await advance(100);

    expect(onFailed).toHaveBeenCalledWith(error);
  });
});
