import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureFlagEvaluations } from "posthog-node";
import type { ResourceAdapterAuthenticatedTeacher } from "@oaknational/resource-adapter-contracts/server";

import { featureFlagCatalogue } from "./catalogue";

const {
  evaluateFlagsMock,
  isEnabledMock,
  loggerErrorMock,
  reloadFeatureFlagsMock,
  raLoggerMock,
  postHogConstructorMock,
} = vi.hoisted(() => ({
  evaluateFlagsMock:
    vi.fn<
      (
        distinctId: string,
        options?: { groups?: Record<string, string | number> },
      ) => Promise<FeatureFlagEvaluations>
    >(),
  isEnabledMock: vi.fn<FeatureFlagEvaluations["isEnabled"]>(),
  reloadFeatureFlagsMock: vi.fn<() => Promise<void>>(),
  loggerErrorMock: vi.fn(),
  raLoggerMock: vi.fn(),
  postHogConstructorMock:
    vi.fn<(apiKey: string, options: Readonly<Record<string, unknown>>) => void>(),
}));

vi.mock("@oaknational/resource-adapter-logger", async (original) => ({
  ...(await original<typeof import("@oaknational/resource-adapter-logger")>()),
  raLogger: (...args: unknown[]) => {
    raLoggerMock(...args);
    return { error: loggerErrorMock };
  },
}));

vi.mock("posthog-node", () => ({
  PostHog: class {
    constructor(...args: [string, Readonly<Record<string, unknown>>]) {
      postHogConstructorMock(...args);
    }

    evaluateFlags = evaluateFlagsMock;
    reloadFeatureFlags = reloadFeatureFlagsMock;
  },
}));

const API_KEY = "phc_test_key";
const HOST = "https://posthog.example";
const POSTHOG_EU_HOST = "https://eu.i.posthog.com";

const teacherInOrganisation: ResourceAdapterAuthenticatedTeacher = {
  teacherId: "teacher_123",
  organisationId: "org_456",
};

function providerAnswers(value: boolean) {
  isEnabledMock.mockReturnValue(value);
  evaluateFlagsMock.mockResolvedValue({
    isEnabled: isEnabledMock,
  } as unknown as FeatureFlagEvaluations);
}

async function loadAdapterModule() {
  vi.resetModules();
  return import("./posthog-adapter");
}

async function loadFreshAdapter() {
  const { PostHogFeatureFlagAdapter } = await loadAdapterModule();
  return new PostHogFeatureFlagAdapter();
}

describe("PostHogFeatureFlagAdapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    evaluateFlagsMock.mockReset();
    isEnabledMock.mockReset();
    reloadFeatureFlagsMock.mockReset().mockResolvedValue(undefined);
    vi.stubEnv("POSTHOG_API_KEY", API_KEY);
    vi.stubEnv("POSTHOG_HOST", HOST);
    vi.stubEnv("POSTHOG_SECRET_KEY", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  describe("client construction", () => {
    it("builds the provider client from the configured key and host", async () => {
      providerAnswers(true);

      await loadFreshAdapter();

      expect(postHogConstructorMock).toHaveBeenCalledWith(API_KEY, { host: HOST });
    });

    it("defaults to the PostHog EU host when POSTHOG_HOST is unset", async () => {
      vi.stubEnv("POSTHOG_HOST", undefined);
      providerAnswers(true);

      await loadFreshAdapter();

      expect(postHogConstructorMock).toHaveBeenCalledWith(API_KEY, {
        host: POSTHOG_EU_HOST,
      });
    });

    it("throws an accurate setup error when POSTHOG_API_KEY is missing", async () => {
      vi.stubEnv("POSTHOG_API_KEY", undefined);

      await expect(loadFreshAdapter()).rejects.toThrow(
        "POSTHOG_API_KEY is required whenever the PostHog adapter is selected, which happens when USE_POSTHOG=true or NODE_ENV=production. Set FEATURE_FLAG_TRANSPORT=in-memory to keep the in-memory flags outside a production deployment.",
      );
    });

    it("shares a single client across adapter instances", async () => {
      providerAnswers(true);
      const { PostHogFeatureFlagAdapter } = await loadAdapterModule();

      new PostHogFeatureFlagAdapter();
      new PostHogFeatureFlagAdapter();

      expect(postHogConstructorMock).toHaveBeenCalledTimes(1);
    });

    it("scopes its logger to feature-flags", async () => {
      providerAnswers(true);

      await loadFreshAdapter();

      expect(raLoggerMock).toHaveBeenCalledWith("feature-flags");
    });
  });

  describe("evaluation", () => {
    it("returns true when the provider marks a flag as enabled", async () => {
      providerAnswers(true);
      const adapter = await loadFreshAdapter();

      await expect(
        adapter.isEnabled("feature-flags-smoke-test-enabled", teacherInOrganisation),
      ).resolves.toBe(true);
    });

    it("returns false when the provider marks a flag as disabled", async () => {
      providerAnswers(false);
      const adapter = await loadFreshAdapter();

      await expect(
        adapter.isEnabled("feature-flags-smoke-test-enabled", teacherInOrganisation),
      ).resolves.toBe(false);
    });

    it("returns all enabled flags for a teacher", async () => {
      providerAnswers(true);
      const adapter = await loadFreshAdapter();

      await expect(adapter.getEnabledFlags(teacherInOrganisation)).resolves.toEqual(
        Object.keys(featureFlagCatalogue),
      );
    });

    it("evaluates a teacher's flags against their ID", async () => {
      providerAnswers(true);
      const adapter = await loadFreshAdapter();

      await adapter.getEnabledFlags(teacherInOrganisation);

      expect(evaluateFlagsMock).toHaveBeenCalledWith("teacher_123", {
        personProperties: { signed_in: true },
      });
    });

    it("evaluates a signed-out caller's flags against the signed-out ID", async () => {
      providerAnswers(true);
      const adapter = await loadFreshAdapter();

      await adapter.isEnabled("model-invocation-paused", null);

      expect(evaluateFlagsMock).toHaveBeenCalledWith("signed-out", {
        personProperties: { signed_in: false },
      });
    });

    it("returns an empty list when no flags are enabled", async () => {
      providerAnswers(false);
      const adapter = await loadFreshAdapter();

      await expect(adapter.getEnabledFlags(teacherInOrganisation)).resolves.toEqual([]);
    });
  });

  describe("local evaluation", () => {
    it("asks PostHog on every evaluation without a secret key", async () => {
      providerAnswers(true);
      const adapter = await loadFreshAdapter();

      await adapter.getEnabledFlags(teacherInOrganisation);

      expect(postHogConstructorMock).toHaveBeenCalledWith(API_KEY, { host: HOST });
      expect(reloadFeatureFlagsMock).not.toHaveBeenCalled();
    });
  });

  describe("provider failure", () => {
    it("resolves false and reports the error instead of rejecting", async () => {
      const providerError = new Error("posthog unavailable");
      evaluateFlagsMock.mockRejectedValue(providerError);
      const adapter = await loadFreshAdapter();

      await expect(
        adapter.isEnabled("feature-flags-smoke-test-enabled", teacherInOrganisation),
      ).resolves.toBe(false);
      expect(loggerErrorMock).toHaveBeenCalledWith(
        new Error("PostHog flag evaluation failed."),
        { report: true },
      );
    });

    it("does not reject when the provider throws synchronously", async () => {
      const providerError = new Error("client misconfigured");
      evaluateFlagsMock.mockImplementation(() => {
        throw providerError;
      });
      const adapter = await loadFreshAdapter();

      await expect(
        adapter.isEnabled("feature-flags-smoke-test-enabled", teacherInOrganisation),
      ).resolves.toBe(false);
      expect(loggerErrorMock).toHaveBeenCalledWith(
        new Error("PostHog flag evaluation failed."),
        { report: true },
      );
    });

    it("returns an empty list when fetching all enabled flags fails", async () => {
      const providerError = new Error("posthog unavailable");
      evaluateFlagsMock.mockRejectedValue(providerError);
      const adapter = await loadFreshAdapter();

      await expect(adapter.getEnabledFlags(teacherInOrganisation)).resolves.toEqual([]);
      expect(loggerErrorMock).toHaveBeenCalledWith(
        new Error("PostHog flag evaluation failed."),
        { report: true },
      );
    });
  });
});
