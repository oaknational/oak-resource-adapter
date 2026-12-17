import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HOST = "https://posthog.example";

const pausedDefinitions = {
  cohorts: {},
  flags: [
    {
      active: true,
      filters: { groups: [{ properties: [], rollout_percentage: 100 }] },
      id: 1,
      key: "model-invocation-paused",
    },
  ],
  group_type_mapping: {},
};

const fetchMock = vi.fn<typeof fetch>();
let definitionsAnswer: () => Response;

function requestsTo(path: string): number {
  return fetchMock.mock.calls.filter(([url]) => new URL(String(url)).pathname === path)
    .length;
}

async function loadFreshAdapter() {
  vi.resetModules();
  const { PostHogFeatureFlagAdapter } = await import("./posthog-adapter");
  return new PostHogFeatureFlagAdapter();
}

describe("PostHogFeatureFlagAdapter with local evaluation", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("POSTHOG_API_KEY", "phc_test_key");
    vi.stubEnv("POSTHOG_HOST", HOST);
    vi.stubEnv("POSTHOG_SECRET_KEY", "phs_test_key");
    definitionsAnswer = () =>
      Response.json(pausedDefinitions, { headers: { ETag: '"v1"' } });
    fetchMock.mockReset().mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === "/flags/definitions") return definitionsAnswer();
      if (path === "/flags/") {
        return Response.json({
          flags: {
            "model-invocation-paused": {
              key: "model-invocation-paused",
              enabled: true,
            },
          },
        });
      }
      return new Response(null, { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("evaluates from one load of the definitions", async () => {
    const adapter = await loadFreshAdapter();

    await expect(
      Promise.all([
        adapter.isEnabled("model-invocation-paused", null),
        adapter.isEnabled("model-invocation-paused", { teacherId: "teacher_1" }),
      ]),
    ).resolves.toEqual([true, true]);
    expect(requestsTo("/flags/definitions")).toBe(1);
    expect(requestsTo("/flags/")).toBe(0);
  });

  it("keeps evaluating locally when a reload finds nothing changed", async () => {
    const adapter = await loadFreshAdapter();
    await adapter.isEnabled("model-invocation-paused", null);
    definitionsAnswer = () => new Response(null, { status: 304 });

    vi.advanceTimersByTime(30_000);

    await expect(adapter.isEnabled("model-invocation-paused", null)).resolves.toBe(
      true,
    );
    expect(requestsTo("/flags/definitions")).toBe(2);
    expect(requestsTo("/flags/")).toBe(0);
  });

  it.each([
    ["truncated JSON", () => new Response('{"flags":[')],
    ["missing flags", () => Response.json({})],
  ] as const)("honours a remote pause after a 200 with %s", async (_, invalid) => {
    definitionsAnswer = () =>
      Response.json({
        flags: pausedDefinitions.flags.map((flag) => ({ ...flag, active: false })),
      });
    const adapter = await loadFreshAdapter();
    await expect(adapter.isEnabled("model-invocation-paused", null)).resolves.toBe(
      false,
    );
    definitionsAnswer = invalid;
    vi.advanceTimersByTime(30_000);

    await expect(adapter.isEnabled("model-invocation-paused", null)).resolves.toBe(
      true,
    );

    expect(requestsTo("/flags/definitions")).toBe(2);
    expect(requestsTo("/flags/")).toBe(1);
  });

  it("asks PostHog per check while definitions cannot be reloaded, then recovers", async () => {
    definitionsAnswer = () => new Response(null, { status: 503 });
    const adapter = await loadFreshAdapter();

    await expect(adapter.isEnabled("model-invocation-paused", null)).resolves.toBe(
      true,
    );
    vi.advanceTimersByTime(10_000);
    await adapter.isEnabled("model-invocation-paused", null);
    expect(requestsTo("/flags/definitions")).toBe(1);
    expect(requestsTo("/flags/")).toBe(2);

    definitionsAnswer = () => Response.json(pausedDefinitions);
    vi.advanceTimersByTime(20_000);

    await expect(adapter.isEnabled("model-invocation-paused", null)).resolves.toBe(
      true,
    );
    expect(requestsTo("/flags/definitions")).toBe(2);
    expect(requestsTo("/flags/")).toBe(2);
  });
});
