import type { Job } from "@oaknational/resource-adapter-db";
import { setErrorReporter } from "@oaknational/resource-adapter-logger";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FatalError } from "workflow";

import { getJob } from "../job-repository";
import { executeTestEchoStep } from "./steps";

vi.mock("workflow", async (original) => ({
  ...(await original<typeof import("workflow")>()),
  getStepMetadata: () => ({
    attempt: 1,
    maxAttempts: 4,
    stepName: "test.echo",
    stepId: "echo",
  }),
}));

vi.mock("../job-repository", () => ({
  getJob: vi.fn(),
}));

const getJobMock = vi.mocked(getJob);

function echoJob(overrides: Partial<Job> = {}): Job {
  const now = new Date("2026-07-23T12:00:00.000Z");
  return {
    completedAt: null,
    concurrencyKey: null,
    countsAgainstClerkUserId: null,
    createdAt: now,
    failureCode: null,
    failureMessage: null,
    id: "bbce8f09-e4a9-46c1-a099-ed346dc5ef4f",
    idempotencyKey: "request-1",
    input: { message: "hello" },
    kind: "test.echo",
    startedAt: null,
    status: "running",
    updatedAt: now,
    workflowRunId: "wrun_test",
    ...overrides,
  };
}

describe("executeTestEchoStep", () => {
  beforeEach(() => {
    getJobMock.mockReset();
  });

  it("resolves for a valid test echo job", async () => {
    getJobMock.mockResolvedValue(echoJob());
    await expect(executeTestEchoStep("job-1")).resolves.toBeUndefined();
    expect(getJobMock).toHaveBeenCalledWith("job-1");
  });

  it.each([null, echoJob({ kind: "generate.worksheet" })])(
    "reports a missing or mismatched job as fatal",
    async (job) => {
      getJobMock.mockResolvedValue(job);
      const report = vi.fn();
      setErrorReporter(report);
      await expect(executeTestEchoStep("job-1")).rejects.toBeInstanceOf(FatalError);
      expect(report).toHaveBeenCalledOnce();
    },
  );

  it("rejects a job whose input does not match the schema", async () => {
    getJobMock.mockResolvedValue(echoJob({ input: { message: "" } }));
    await expect(executeTestEchoStep("job-1")).rejects.toThrow();
  });
});
