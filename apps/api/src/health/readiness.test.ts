import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getHealth } from "../../app/health/route";
import { dynamic, GET, OPTIONS } from "../../app/health/ready/route";

const { openai, probeDatabase, recorder } = vi.hoisted(() => ({
  openai: vi.fn(),
  probeDatabase: vi.fn(),
  recorder: vi.fn(),
}));

vi.mock("openai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("openai")>()),
  default: openai,
}));
vi.mock("@oaknational/resource-adapter-ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@oaknational/resource-adapter-ai")>()),
  createDatabaseInvocationRecorder: recorder,
}));
vi.mock("@oaknational/resource-adapter-db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@oaknational/resource-adapter-db")>()),
  probeDatabase,
}));

const request = () =>
  new NextRequest("http://localhost:3001/health/ready", {
    headers: { Origin: "http://localhost:3000" },
  });

const connectedDatabase = {
  label: "Database",
  status: "ready",
  message: "Database connected.",
};

const configuredStorage = {
  label: "Artifact storage",
  status: "ready",
  message: "Artifact storage configured.",
};

beforeEach(() => {
  vi.clearAllMocks();
  probeDatabase.mockResolvedValue(null);
  vi.stubEnv("MODEL_TRANSPORT", undefined);
  vi.stubEnv("OPENAI_API_KEY", undefined);
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("MODERATION_TRANSPORT", undefined);
  vi.stubEnv("MODERATION_API_URL", "https://moderation.test");
  vi.stubEnv("RESOURCE_ARTIFACTS_BUCKET", "oak-ow-staging-ldn-ora-artifacts");
  vi.stubEnv("RESOURCE_ADAPTER_ALLOWED_ORIGINS", "http://localhost:3000");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Readiness must not use the network");
    }),
  );
});

afterEach(() => {
  expect(openai).not.toHaveBeenCalled();
  expect(recorder).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("configuration readiness", () => {
  it.each([undefined, "openai"])(
    "accepts configured OpenAI with selector %s",
    async (selector) => {
      vi.stubEnv("MODEL_TRANSPORT", selector);
      vi.stubEnv("OPENAI_API_KEY", "test-value-not-validated-with-provider");
      const response = await GET(request());
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        status: "ready",
        checks: {
          database: connectedDatabase,
          modelConfiguration: {
            label: "Model configuration",
            status: "ready",
            message: "OpenAI transport configured.",
          },
          moderationConfiguration: {
            label: "Moderation configuration",
            status: "ready",
            message: "Moderation service configured.",
          },
          artifactStorage: configuredStorage,
        },
      });
    },
  );

  it("accepts explicit deterministic mode without a key in a production build", async () => {
    vi.stubEnv("MODEL_TRANSPORT", "deterministic");
    vi.stubEnv("NODE_ENV", "production");
    const response = await GET(request());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ready",
      checks: {
        modelConfiguration: {
          status: "ready",
          message: "Deterministic transport configured.",
        },
      },
    });
  });

  it.each([
    {
      selector: undefined,
      key: undefined,
      vercel: undefined,
      code: "MISSING_OPENAI_API_KEY",
      message: "OPENAI_API_KEY is not configured.",
    },
    {
      selector: "openai",
      key: " \n\t",
      vercel: undefined,
      code: "MISSING_OPENAI_API_KEY",
      message: "OPENAI_API_KEY is not configured.",
    },
    {
      selector: "secret-value-in-the-wrong-variable",
      key: "secret-key",
      vercel: undefined,
      code: "UNKNOWN_MODEL_TRANSPORT",
      message: "MODEL_TRANSPORT must be openai or deterministic.",
    },
    {
      selector: "deterministic",
      key: "secret-key",
      vercel: "production",
      code: "DETERMINISTIC_TRANSPORT_FORBIDDEN",
      message: "Deterministic model transport is not allowed in production.",
    },
  ])(
    "reports $code without exposing environment values",
    async ({ selector, key, vercel, code, message }) => {
      vi.stubEnv("MODEL_TRANSPORT", selector);
      vi.stubEnv("OPENAI_API_KEY", key);
      vi.stubEnv("VERCEL_ENV", vercel);
      const response = await GET(request());
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body).toMatchObject({
        status: "not-ready",
        checks: {
          modelConfiguration: {
            label: "Model configuration",
            status: "not-ready",
            code,
            message,
            retryable: false,
          },
        },
      });
      expect(JSON.stringify(body)).not.toContain("secret-");
      expect(JSON.stringify(body)).not.toContain("stack");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
        "http://localhost:3000",
      );
    },
  );

  it("reevaluates configuration on every uncached request", async () => {
    expect(dynamic).toBe("force-dynamic");
    expect((await GET(request())).status).toBe(503);
    vi.stubEnv("MODEL_TRANSPORT", "deterministic");
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:3000",
    );
  });

  it("keeps liveness and preflight available without model configuration", async () => {
    const health = getHealth(request());
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toEqual({ status: "ok" });
    const preflight = OPTIONS(request());
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
  });
});

describe("moderation readiness", () => {
  const configuredModel = () => {
    vi.stubEnv("MODEL_TRANSPORT", "deterministic");
  };

  it("accepts the deterministic moderator outside production without a service URL", async () => {
    configuredModel();
    vi.stubEnv("MODERATION_TRANSPORT", "deterministic");
    vi.stubEnv("MODERATION_API_URL", undefined);

    const response = await GET(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      checks: {
        moderationConfiguration: {
          status: "ready",
          message: "Deterministic moderation configured.",
        },
      },
    });
  });

  it.each([
    {
      selector: undefined,
      url: " ",
      vercel: undefined,
      code: "MISSING_MODERATION_API_URL",
      message: "MODERATION_API_URL is not configured.",
    },
    {
      selector: "secret-value-in-the-wrong-variable",
      url: "https://moderation.test",
      vercel: undefined,
      code: "UNKNOWN_MODERATION_TRANSPORT",
      message: "MODERATION_TRANSPORT must be service or deterministic.",
    },
    {
      selector: "deterministic",
      url: "https://moderation.test",
      vercel: "production",
      code: "DETERMINISTIC_MODERATION_FORBIDDEN",
      message: "Deterministic moderation is not allowed in production.",
    },
  ])(
    "reports $code as needing intervention without exposing environment values",
    async ({ selector, url, vercel, code, message }) => {
      vi.stubEnv("MODEL_TRANSPORT", "openai");
      vi.stubEnv("OPENAI_API_KEY", "test-value-not-validated-with-provider");
      vi.stubEnv("MODERATION_TRANSPORT", selector);
      vi.stubEnv("MODERATION_API_URL", url);
      vi.stubEnv("VERCEL_ENV", vercel);

      const response = await GET(request());
      const body = await response.json();

      expect(response.status).toBe(503);
      expect(body).toMatchObject({
        status: "not-ready",
        checks: {
          moderationConfiguration: {
            label: "Moderation configuration",
            status: "not-ready",
            code,
            message,
            retryable: false,
          },
        },
      });
      expect(JSON.stringify(body)).not.toContain("secret-");
    },
  );
});

describe("database readiness", () => {
  const configured = () => {
    vi.stubEnv("MODEL_TRANSPORT", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-value-not-validated-with-provider");
  };

  it.each([
    {
      failure: "not-configured",
      code: "DATABASE_NOT_CONFIGURED",
      message: "The database connection is not configured.",
      retryable: false,
    },
    {
      failure: "certificate-rejected",
      code: "DATABASE_CERTIFICATE_REJECTED",
      message: "The database's certificate was not trusted.",
      retryable: false,
    },
    {
      failure: "refused",
      code: "DATABASE_REFUSED_CONNECTION",
      message: "The database refused the connection.",
      retryable: false,
    },
    {
      failure: "unavailable",
      code: "DATABASE_UNAVAILABLE",
      message: "The database could not be reached.",
      retryable: true,
    },
  ])("reports $code as retryable=$retryable", async (expected) => {
    configured();
    probeDatabase.mockResolvedValue(expected.failure);

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      status: "not-ready",
      checks: {
        database: {
          label: "Database",
          status: "not-ready",
          code: expected.code,
          message: expected.message,
          retryable: expected.retryable,
        },
      },
    });
  });

  it("serves no detail from the failure beyond its code", async () => {
    configured();
    probeDatabase.mockResolvedValue("refused");

    const body = await (await GET(request())).json();

    expect(JSON.stringify(body)).not.toContain("ora_app_user");
    expect(JSON.stringify(body)).not.toContain("34.");
  });

  it("is probed once per request", async () => {
    configured();

    await GET(request());

    expect(probeDatabase).toHaveBeenCalledOnce();
  });
});

describe("artifact storage readiness", () => {
  const provider =
    "projects/1/locations/global/workloadIdentityPools/vercel/providers/vercel";
  const serviceAccount = "wif-vercel-ora@oak.iam.gserviceaccount.com";

  const configured = () => {
    vi.stubEnv("MODEL_TRANSPORT", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-value-not-validated-with-provider");
  };

  const deployed = () => {
    configured();
    vi.stubEnv("VERCEL_ENV", "preview");
  };

  const withIdentity = () => {
    vi.stubEnv("GCP_SERVICE_ACCOUNT", serviceAccount);
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", provider);
  };

  it("accepts a local server with a bucket and no federated identity", async () => {
    configured();

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: "ready",
      checks: { artifactStorage: configuredStorage },
    });
  });

  it("reports a local server with no bucket, which is where uploads would go", async () => {
    configured();
    vi.stubEnv("RESOURCE_ARTIFACTS_BUCKET", "");

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      status: "not-ready",
      checks: {
        artifactStorage: {
          status: "not-ready",
          code: "ARTIFACT_STORAGE_NOT_CONFIGURED",
          message: "The artifact storage bucket is not configured.",
          retryable: false,
        },
      },
    });
  });

  it("accepts a deployment with a bucket and a federated identity", async () => {
    deployed();
    withIdentity();

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: "ready",
      checks: {
        artifactStorage: { status: "ready", message: "Artifact storage configured." },
      },
    });
  });

  it.each([
    {
      code: "ARTIFACT_STORAGE_NOT_CONFIGURED",
      message: "The artifact storage bucket is not configured.",
      stub: () => {
        vi.stubEnv("RESOURCE_ARTIFACTS_BUCKET", "");
        withIdentity();
      },
    },
    {
      code: "ARTIFACT_STORAGE_EMULATOR_HOST_OVERRIDE",
      message: "The storage SDK emulator host must be unset.",
      stub: () => {
        withIdentity();
        vi.stubEnv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:4443");
      },
    },
    {
      code: "ARTIFACT_STORAGE_IDENTITY_NOT_FEDERATED",
      message: "The artifact storage identity is not federated.",
      stub: () => {},
    },
    {
      code: "ARTIFACT_STORAGE_IDENTITY_INCOMPLETE",
      message: "The artifact storage identity is incomplete.",
      stub: () => vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", provider),
    },
  ])("reports $code as needing intervention", async (expected) => {
    deployed();
    expected.stub();

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      status: "not-ready",
      checks: {
        artifactStorage: {
          label: "Artifact storage",
          status: "not-ready",
          code: expected.code,
          message: expected.message,
          retryable: false,
        },
      },
    });
  });

  it("names neither the bucket nor the account it could not use", async () => {
    deployed();
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", provider);
    vi.stubEnv("GCP_SERVICE_ACCOUNT", "123-compute@developer.gserviceaccount.com");

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      checks: { artifactStorage: { code: "ARTIFACT_STORAGE_IDENTITY_INCOMPLETE" } },
    });
    expect(JSON.stringify(body)).not.toContain("oak-ow-staging-ldn-ora-artifacts");
    expect(JSON.stringify(body)).not.toContain("gserviceaccount.com");
  });
});
