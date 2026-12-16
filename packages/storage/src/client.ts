import { Storage } from "@google-cloud/storage";
import { PassThroughClient } from "google-auth-library";

import { readFederatedIdentity, type FederatedIdentity } from "./configuration.js";
import { buildExternalAccountOptions } from "./credentials.js";

let cached: { client: Storage; key: string } | undefined;

/**
 * Storage resolves a project on its first request even though object requests
 * never send one. Left to the credentials, that fails against the emulator and
 * needs Resource Manager access under federation.
 */
const emulatorProjectId = "local-emulator";

function serviceAccountProject(serviceAccount: string): string {
  const project = /@([a-z][a-z\d-]*)\.iam\.gserviceaccount\.com$/.exec(
    serviceAccount,
  )?.[1];
  if (!project) {
    throw new Error(
      "GCP_SERVICE_ACCOUNT must be a service account email ending in .iam.gserviceaccount.com.",
    );
  }
  return project;
}

function createStorage(
  identity: FederatedIdentity | null,
  emulator: string | undefined,
): Storage {
  if (emulator) {
    const url = new URL(emulator);
    if (
      identity !== null ||
      process.env.VERCEL_ENV ||
      url.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.origin !== emulator
    ) {
      throw new Error(
        "Artifact storage emulation requires a local HTTP origin without federation or Vercel.",
      );
    }
    return new Storage({
      apiEndpoint: emulator,
      // v9 authenticates against custom endpoints whatever
      // useAuthWithCustomEndpoint says:
      // https://github.com/googleapis/google-cloud-node/issues/9873
      authClient: new PassThroughClient(),
      projectId: emulatorProjectId,
    });
  }
  return identity
    ? new Storage({
        credentials: buildExternalAccountOptions(identity),
        projectId: serviceAccountProject(identity.serviceAccount),
      })
    : new Storage();
}

/** Whether federation is configured; this does not attempt a token exchange. */
export function isFederated(): boolean {
  return readFederatedIdentity() !== null;
}

export function getStorage(): Storage {
  const identity = readFederatedIdentity();
  const emulator = process.env.RESOURCE_ARTIFACTS_EMULATOR_ORIGIN;
  const identityKey = identity
    ? `${identity.workloadIdentityProvider}|${identity.serviceAccount}`
    : "application-default";

  const key = `${identityKey}:${emulator ?? ""}`;

  // The impersonated access token is cached inside the auth client, so building
  // a Storage per call would repeat the STS exchange every time.
  if (cached?.key !== key) {
    cached = { client: createStorage(identity, emulator), key };
  }

  return cached.client;
}
