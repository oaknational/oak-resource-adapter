import * as Sentry from "@sentry/nextjs";
import { raLogger } from "@oaknational/resource-adapter-logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initSentry } from "./init";

vi.mock("@sentry/nextjs", () => ({
  init: vi.fn(),
  captureException: vi.fn(),
}));

const DSN = "https://public@o0.ingest.sentry.io/0";

describe("initSentry wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SENTRY_DSN", undefined);
    vi.stubEnv("SENTRY_ENVIRONMENT", undefined);
    vi.stubEnv("VERCEL_ENV", undefined);
    vi.stubEnv("VERCEL_TARGET_ENV", undefined);
    vi.stubEnv("NODE_ENV", "test");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("initialises Sentry and reports errors when a DSN is set", () => {
    vi.stubEnv("SENTRY_DSN", DSN);

    initSentry();

    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: DSN,
        dataCollection: expect.objectContaining({
          httpHeaders: false,
          urlQueryParams: false,
          httpBodies: [],
          cookies: false,
        }),
      }),
    );

    const err = new Error("boom");
    raLogger("capabilities").error(err, { report: true });

    expect(Sentry.captureException).toHaveBeenCalledWith(err, {});
  });

  it("sends an error's context to Sentry as extra data", () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    initSentry();

    const err = new Error("boom");
    raLogger("curriculum").error(err, {
      report: true,
      context: { lessonSlug: "a-lesson" },
    });

    expect(Sentry.captureException).toHaveBeenCalledWith(err, {
      extra: { lessonSlug: "a-lesson" },
    });
  });

  it("groups by the original stack and stable category, excluding individual job IDs", () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    initSentry();
    const err = new Error("Step failed");
    raLogger("jobs").error(err, {
      report: true,
      context: { jobId: "job-1", attempt: 4 },
      fingerprint: ["jobs", "apply", "moderation TIMED_OUT"],
    });
    expect(Sentry.captureException).toHaveBeenCalledWith(err, {
      extra: { jobId: "job-1", attempt: 4 },
      fingerprint: ["{{ default }}", "jobs", "apply", "moderation TIMED_OUT"],
    });
  });

  it("tags events with SENTRY_ENVIRONMENT when set", () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    vi.stubEnv("SENTRY_ENVIRONMENT", "staging");

    initSentry();

    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ environment: "staging" }),
    );
  });

  it("does nothing and registers no reporter when no DSN is set", () => {
    initSentry();

    expect(Sentry.init).not.toHaveBeenCalled();

    raLogger("capabilities").error(new Error("boom"), { report: true });

    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it.each([
    { environment: "preview", target: "preview" },
    { environment: "preview", target: "staging" },
    { environment: "production", target: "production" },
  ])("throws on $target when no DSN is set", async ({ environment, target }) => {
    vi.stubEnv("VERCEL_ENV", environment);
    vi.stubEnv("VERCEL_TARGET_ENV", target);
    vi.stubEnv("NODE_ENV", "production");

    expect(() => initSentry()).toThrow(/SENTRY_DSN is not set/);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it("stays quiet in local Vercel development without a DSN", () => {
    vi.stubEnv("VERCEL_ENV", "development");
    vi.stubEnv("NODE_ENV", "development");

    expect(() => initSentry()).not.toThrow();
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it("stays quiet when a served build has no DSN", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(() => initSentry()).not.toThrow();
    expect(Sentry.init).not.toHaveBeenCalled();
  });
});
