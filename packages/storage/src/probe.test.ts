import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { probeArtifactStorage } from "./probe.js";

const provider =
  "projects/1/locations/global/workloadIdentityPools/vercel/providers/vercel";
const serviceAccount = "wif-vercel-ora@oak.iam.gserviceaccount.com";

beforeEach(() => {
  vi.stubEnv("RESOURCE_ARTIFACTS_BUCKET", "oak-ow-staging-ldn-ora-artifacts");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function stubFederatedIdentity(): void {
  vi.stubEnv("GCP_SERVICE_ACCOUNT", serviceAccount);
  vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", provider);
}

describe("probeArtifactStorage", () => {
  it("passes locally on application default credentials alone", () => {
    expect(probeArtifactStorage({ requireFederatedIdentity: false })).toBeNull();
  });

  it("passes on a deployment with a complete federated identity", () => {
    stubFederatedIdentity();

    expect(probeArtifactStorage({ requireFederatedIdentity: true })).toBeNull();
  });

  it("reports a deployment with no federated identity to impersonate with", () => {
    expect(probeArtifactStorage({ requireFederatedIdentity: true })).toBe(
      "identity-not-federated",
    );
  });

  it("rejects the SDK endpoint override even with a complete identity", () => {
    stubFederatedIdentity();
    vi.stubEnv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:4443");
    expect(probeArtifactStorage({ requireFederatedIdentity: true })).toBe(
      "emulator-host-override",
    );
  });

  it.each([undefined, "123-compute@developer.gserviceaccount.com"])(
    "reports an incomplete identity when the account cannot supply a project (%s)",
    (account) => {
      vi.stubEnv("GCP_WORKLOAD_IDENTITY_PROVIDER", provider);
      vi.stubEnv("GCP_SERVICE_ACCOUNT", account);

      for (const requireFederatedIdentity of [true, false]) {
        expect(probeArtifactStorage({ requireFederatedIdentity })).toBe(
          "identity-incomplete",
        );
      }
    },
  );

  it("reports a missing bucket ahead of the identity, since neither can write", () => {
    vi.stubEnv("RESOURCE_ARTIFACTS_BUCKET", "");
    stubFederatedIdentity();

    expect(probeArtifactStorage({ requireFederatedIdentity: true })).toBe(
      "bucket-not-configured",
    );
  });
});
