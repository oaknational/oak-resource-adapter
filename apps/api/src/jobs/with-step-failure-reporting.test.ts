import { inspect } from "node:util";
import { DrizzleQueryError } from "drizzle-orm";
import { ModelInvocationError } from "@oaknational/resource-adapter-ai";
import { CurriculumError } from "@oaknational/resource-adapter-curriculum";
import { setErrorReporter } from "@oaknational/resource-adapter-logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FatalError, getStepMetadata, RetryableError } from "workflow";

import { ScaffoldModerationError } from "../worksheet-scaffolding/moderate-scaffold";
import { JobInvariantError } from "./domain";
import { withStepFailureReporting } from "./with-step-failure-reporting";

vi.mock("workflow", async (original) => ({
  ...(await original<typeof import("workflow")>()),
  getStepMetadata: vi.fn(),
}));

const reporter = vi.fn();
const metadata = {
  attempt: 4,
  maxAttempts: 4,
  stepId: "step_test",
  stepName: "test",
  stepStartedAt: new Date(),
};

describe("withStepFailureReporting", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getStepMetadata).mockReturnValue(metadata);
    reporter.mockReset();
    setErrorReporter(reporter);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the result", async () => {
    await expect(
      withStepFailureReporting("job", () => Promise.resolve("done")),
    ).resolves.toBe("done");
  });

  it("preserves the retry time without exposing the original error to Workflow", async () => {
    vi.mocked(getStepMetadata).mockReturnValue({ ...metadata, attempt: 3 });
    const retryAfter = new Date(Date.now() + 60000);
    const error = new RetryableError("private input", { retryAfter });
    const failure: unknown = await withStepFailureReporting("job", () =>
      Promise.reject(error),
    ).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(RetryableError);
    expect(failure).toMatchObject({ retryAfter });
    expect(inspect(failure)).not.toContain("private input");
    expect(reporter).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    [
      new ModelInvocationError({
        code: "RECORDING_UNAVAILABLE",
        cause: new Error("private input"),
      }),
      "model RECORDING_UNAVAILABLE",
    ],
    [
      new DrizzleQueryError(
        "insert into resource_documents values ($1)",
        ["private input"],
        Object.assign(new Error("private input"), { code: "23505" }),
      ),
      "SQLSTATE 23505",
    ],
    [new ScaffoldModerationError("TIMED_OUT"), "moderation TIMED_OUT"],
    [new Error("private input"), "unexpected error"],
  ] as const)(
    "reports only safe details after retries (case %#)",
    async (error, reason) => {
      const failure: unknown = await withStepFailureReporting("job", () =>
        Promise.reject(error),
      ).catch((e: unknown) => e);
      expect(failure).toEqual(new Error(`Job step test failed: ${reason}.`));
      expect(reporter).toHaveBeenCalledExactlyOnceWith(
        failure,
        {
          jobId: "job",
          stepName: "test",
          stepId: "step_test",
          attempt: 4,
        },
        ["job", "test", reason],
      );
      expect(
        inspect([failure, reporter.mock.calls, vi.mocked(console.error).mock.calls], {
          depth: null,
        }),
      ).not.toContain("private input");
    },
  );

  it("reports curriculum diagnostics when a required material read exhausts retries", async () => {
    const leak = "leak-7f3a";
    const cause = new CurriculumError(`${leak} response`, {
      code: "upstream-unavailable",
      diagnostics: { httpStatus: 503 },
    });
    const error = new Error(`${leak} dependency details`, { cause });
    await expect(
      withStepFailureReporting("job", () => Promise.reject(error)),
    ).rejects.toThrow("curriculum upstream-unavailable");
    expect(reporter).toHaveBeenCalledExactlyOnceWith(
      expect.any(Error),
      expect.objectContaining({ httpStatus: 503 }),
      ["job", "test", "curriculum upstream-unavailable"],
    );
    expect(inspect(reporter.mock.calls)).not.toContain(leak);
  });

  it("retains the invariant and its throw site", async () => {
    const message = "The suggestion job no longer targets the adaptation head.";
    const error = new JobInvariantError(message);
    await expect(
      withStepFailureReporting("job", () => Promise.reject(error)),
    ).rejects.toThrow("Job step test failed: " + message);
    const reported = reporter.mock.calls[0]![0] as Error;
    expect(reported.stack).toContain("with-step-failure-reporting.test.ts:");
    expect(reporter.mock.calls[0]![2]).toEqual(["job", "test", message]);
  });

  it("reports a fatal error immediately and keeps it fatal", async () => {
    vi.mocked(getStepMetadata).mockReturnValue({ ...metadata, attempt: 1 });
    await expect(
      withStepFailureReporting("job", () =>
        Promise.reject(new FatalError("private input")),
      ),
    ).rejects.toBeInstanceOf(FatalError);
    expect(reporter).toHaveBeenCalledOnce();
    expect(inspect(reporter.mock.calls)).not.toContain("private input");
  });
});
