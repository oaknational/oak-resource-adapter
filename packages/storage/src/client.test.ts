import { PassThroughClient } from "google-auth-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/oidc", () => ({ getVercelOidcToken: vi.fn() }));

const provider =
  "projects/1/locations/global/workloadIdentityPools/vercel/providers/vercel";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", provider);
  vi.stubEnv("GCP_SERVICE_ACCOUNT", "storage@storage-test.iam.gserviceaccount.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("getStorage", () => {
  it.each([
    { mode: "local ADC", provider: "", origin: "" },
    { mode: "federation", provider, origin: "" },
    { mode: "emulator", provider: "", origin: "http://127.0.0.1:4443" },
  ])("rejects STORAGE_EMULATOR_HOST with $mode", async (config) => {
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", config.provider);
    vi.stubEnv("RESOURCE_ARTIFACTS_EMULATOR_ORIGIN", config.origin);
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:4444");
    const { getStorage } = await import("./client.js");
    expect(() => getStorage()).toThrow("Unset STORAGE_EMULATOR_HOST");
  });

  it("uses a local emulator for both metadata and object requests", async () => {
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("RESOURCE_ARTIFACTS_EMULATOR_ORIGIN", "http://127.0.0.1:4443");
    const { getStorage } = await import("./client.js");
    const storage = getStorage();
    expect(storage.apiEndpoint).toBe("http://127.0.0.1:4443");
    expect(storage.baseUrl).toBe("http://127.0.0.1:4443/storage/v1");
    expect(storage.projectId).toBe("local-emulator");
    expect(await storage.storageTransport.authClient.getClient()).toBeInstanceOf(
      PassThroughClient,
    );
    expect(getStorage()).toBe(storage);
    vi.stubEnv("RESOURCE_ARTIFACTS_EMULATOR_ORIGIN", "http://127.0.0.1:4444");
    expect(getStorage()).not.toBe(storage);
  });

  it.each([
    { origin: "https://storage.example.com", vercel: "", federated: false },
    { origin: "http://127.0.0.1:4443/storage/v1", vercel: "", federated: false },
    { origin: "http://127.0.0.1:4443", vercel: "preview", federated: false },
    { origin: "http://127.0.0.1:4443", vercel: "", federated: true },
  ])(
    "refuses nonlocal or hosted emulator configuration: $origin $vercel $federated",
    async ({ origin, vercel, federated }) => {
      vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", federated ? provider : "");
      vi.stubEnv("VERCEL_ENV", vercel);
      vi.stubEnv("RESOURCE_ARTIFACTS_EMULATOR_ORIGIN", origin);
      const { getStorage } = await import("./client.js");
      expect(() => getStorage()).toThrow("Artifact storage emulation requires");
    },
  );

  it("refuses a service account that does not name its project", async () => {
    vi.stubEnv("GCP_SERVICE_ACCOUNT", "123-compute@developer.gserviceaccount.com");
    const { getStorage } = await import("./client.js");
    expect(() => getStorage()).toThrow(
      "GCP_SERVICE_ACCOUNT must be a service account email",
    );
  });

  it("lets the SDK cache its auth client and retrieve fresh subject tokens", async () => {
    const { getVercelOidcToken } = await import("@vercel/oidc");
    vi.mocked(getVercelOidcToken)
      .mockResolvedValueOnce("first-request-token")
      .mockResolvedValueOnce("second-request-token");
    const { getStorage, isFederated } = await import("./client.js");

    expect(isFederated()).toBe(true);
    const storage = getStorage();
    const auth = await storage.storageTransport.authClient.getClient();

    expect(getStorage()).toBe(storage);
    expect(await storage.storageTransport.authClient.getClient()).toBe(auth);
    expect(getVercelOidcToken).not.toHaveBeenCalled();
    expect(auth).toMatchObject({
      scopes: expect.arrayContaining([
        "https://www.googleapis.com/auth/cloud-platform",
      ]),
    });
    if (
      !("retrieveSubjectToken" in auth) ||
      typeof auth.retrieveSubjectToken !== "function"
    ) {
      throw new Error("Storage did not construct an external-account client.");
    }
    await expect(auth.retrieveSubjectToken()).resolves.toBe("first-request-token");
    await expect(auth.retrieveSubjectToken()).resolves.toBe("second-request-token");
    expect(getVercelOidcToken).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["GCP_SERVICE_ACCOUNT", "other@storage-test.iam.gserviceaccount.com"],
    ["GCP_WORKLOAD_IDENTITY_PROVIDER", `${provider}-changed`],
  ])("replaces the cached client when %s changes", async (variable, value) => {
    const { getStorage } = await import("./client.js");
    const original = getStorage();

    vi.stubEnv(variable, value);
    const replacement = getStorage();

    expect(replacement).not.toBe(original);
    expect(getStorage()).toBe(replacement);
  });

  it("switches to local ADC when federation is removed", async () => {
    const { getStorage, isFederated } = await import("./client.js");
    const federated = getStorage();

    vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", "");
    const local = getStorage();

    expect(isFederated()).toBe(false);
    expect(local).not.toBe(federated);
    expect(local.storageTransport.authClient.jsonContent).toBeNull();
    expect(getStorage()).toBe(local);
  });
});
