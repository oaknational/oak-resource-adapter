export type FederatedIdentity = {
  projectId: string;
  serviceAccount: string;
  workloadIdentityProvider: string;
};

export type IdentityConfiguration =
  | { kind: "application-default" }
  | { kind: "federated"; identity: FederatedIdentity }
  | { kind: "incomplete" };

export function readBucketName(): string | null {
  return process.env.RESOURCE_ARTIFACTS_BUCKET?.trim() || null;
}

// The SDK honours this override even when the client has real credentials.
export function hasStorageEmulatorHost(): boolean {
  return process.env.STORAGE_EMULATOR_HOST !== undefined;
}

export function readIdentityConfiguration(): IdentityConfiguration {
  const workloadIdentityProvider = process.env.GCP_WORKLOAD_IDENTITY_PROVIDER?.trim();

  if (!workloadIdentityProvider) {
    return { kind: "application-default" };
  }

  const serviceAccount = process.env.GCP_SERVICE_ACCOUNT?.trim() ?? "";
  const projectId = /^[^@\s]+@([a-z][a-z\d-]*)\.iam\.gserviceaccount\.com$/.exec(
    serviceAccount,
  )?.[1];

  if (!projectId) {
    return { kind: "incomplete" };
  }

  return {
    kind: "federated",
    identity: { projectId, serviceAccount, workloadIdentityProvider },
  };
}

/**
 * Returns null where application default credentials apply, which is locally.
 *
 * @throws when a provider is set without an account that names its project.
 */
export function readFederatedIdentity(): FederatedIdentity | null {
  const configuration = readIdentityConfiguration();

  if (configuration.kind === "incomplete") {
    throw new Error(
      "GCP_SERVICE_ACCOUNT must be a service account email of the form NAME@PROJECT_ID.iam.gserviceaccount.com.",
    );
  }

  return configuration.kind === "federated" ? configuration.identity : null;
}
