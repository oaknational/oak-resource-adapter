import {
  probeDatabase,
  type DatabaseProbeFailure,
} from "@oaknational/resource-adapter-db";
import {
  probeArtifactStorage,
  type StorageProbeFailure,
} from "@oaknational/resource-adapter-storage";

import {
  ModelConfigurationError,
  modelConfigurationErrors,
  resolveModelTransport,
} from "../ai/model-configuration";
import { isDeployment } from "../environment";
import {
  ModerationConfigurationError,
  moderationConfigurationErrors,
  resolveModerationTransport,
} from "../moderation/moderation-configuration";

/** Public responses must use fixed messages, never upstream errors or env values. */
const readinessMessages = {
  ...modelConfigurationErrors,
  ...moderationConfigurationErrors,
  OPENAI_TRANSPORT_CONFIGURED: "OpenAI transport configured.",
  DETERMINISTIC_TRANSPORT_CONFIGURED: "Deterministic transport configured.",
  MODERATION_SERVICE_CONFIGURED: "Moderation service configured.",
  DETERMINISTIC_MODERATION_CONFIGURED: "Deterministic moderation configured.",
  DATABASE_CONNECTED: "Database connected.",
  DATABASE_NOT_CONFIGURED: "The database connection is not configured.",
  DATABASE_CERTIFICATE_REJECTED: "The database's certificate was not trusted.",
  DATABASE_REFUSED_CONNECTION: "The database refused the connection.",
  DATABASE_UNAVAILABLE: "The database could not be reached.",
  ARTIFACT_STORAGE_CONFIGURED: "Artifact storage configured.",
  ARTIFACT_STORAGE_NOT_CONFIGURED: "The artifact storage bucket is not configured.",
  ARTIFACT_STORAGE_EMULATOR_HOST_OVERRIDE:
    "The storage SDK emulator host must be unset.",
  ARTIFACT_STORAGE_IDENTITY_INCOMPLETE: "The artifact storage identity is incomplete.",
  ARTIFACT_STORAGE_IDENTITY_NOT_FEDERATED:
    "The artifact storage identity is not federated.",
} as const;

type ReadinessCode = keyof typeof readinessMessages;

/**
 * These failures need operator intervention rather than a deployment retry.
 * Keep failure codes in sync with scripts/check-deployment-readiness.mjs so
 * its log allowlist recognises them.
 */
const terminalCodes: ReadonlySet<string> = new Set([
  ...Object.keys(modelConfigurationErrors),
  ...Object.keys(moderationConfigurationErrors),
  "DATABASE_NOT_CONFIGURED",
  "DATABASE_CERTIFICATE_REJECTED",
  "DATABASE_REFUSED_CONNECTION",
  "ARTIFACT_STORAGE_NOT_CONFIGURED",
  "ARTIFACT_STORAGE_EMULATOR_HOST_OVERRIDE",
  "ARTIFACT_STORAGE_IDENTITY_INCOMPLETE",
  "ARTIFACT_STORAGE_IDENTITY_NOT_FEDERATED",
]);

type CheckOutcome = Readonly<{
  label: string;
  status: "ready" | "not-ready";
  code: ReadinessCode;
}>;

export type ReadinessCheck = Readonly<{
  label: string;
  status: "ready" | "not-ready";
  message: string;
  code?: ReadinessCode;
  retryable?: boolean;
}>;

function modelConfiguration(): CheckOutcome {
  const label = "Model configuration";
  try {
    return {
      label,
      status: "ready",
      code:
        resolveModelTransport() === "openai"
          ? "OPENAI_TRANSPORT_CONFIGURED"
          : "DETERMINISTIC_TRANSPORT_CONFIGURED",
    };
  } catch (error) {
    if (!(error instanceof ModelConfigurationError)) {
      throw error;
    }
    return { label, status: "not-ready", code: error.configurationCode };
  }
}

function moderationConfiguration(): CheckOutcome {
  const label = "Moderation configuration";
  try {
    return {
      label,
      status: "ready",
      code:
        resolveModerationTransport() === "service"
          ? "MODERATION_SERVICE_CONFIGURED"
          : "DETERMINISTIC_MODERATION_CONFIGURED",
    };
  } catch (error) {
    if (!(error instanceof ModerationConfigurationError)) {
      throw error;
    }
    return { label, status: "not-ready", code: error.configurationCode };
  }
}

const databaseCodes: Record<DatabaseProbeFailure, ReadinessCode> = {
  "certificate-rejected": "DATABASE_CERTIFICATE_REJECTED",
  "not-configured": "DATABASE_NOT_CONFIGURED",
  refused: "DATABASE_REFUSED_CONNECTION",
  unavailable: "DATABASE_UNAVAILABLE",
};

async function database(): Promise<CheckOutcome> {
  const label = "Database";
  const failure = await probeDatabase();

  return failure
    ? { label, status: "not-ready", code: databaseCodes[failure] }
    : { label, status: "ready", code: "DATABASE_CONNECTED" };
}

const storageCodes: Record<StorageProbeFailure, ReadinessCode> = {
  "bucket-not-configured": "ARTIFACT_STORAGE_NOT_CONFIGURED",
  "emulator-host-override": "ARTIFACT_STORAGE_EMULATOR_HOST_OVERRIDE",
  "identity-incomplete": "ARTIFACT_STORAGE_IDENTITY_INCOMPLETE",
  "identity-not-federated": "ARTIFACT_STORAGE_IDENTITY_NOT_FEDERATED",
};

/**
 * A deployment must impersonate a service account; elsewhere the same bucket is
 * reached with the developer's own credentials, which no configuration names.
 */
function artifactStorage(): CheckOutcome {
  const label = "Artifact storage";
  const failure = probeArtifactStorage({
    requireFederatedIdentity: isDeployment(),
  });

  return failure
    ? { label, status: "not-ready", code: storageCodes[failure] }
    : { label, status: "ready", code: "ARTIFACT_STORAGE_CONFIGURED" };
}

function describeCheck({ label, status, code }: CheckOutcome): ReadinessCheck {
  return {
    label,
    status,
    message: readinessMessages[code],
    ...(status === "not-ready" ? { code, retryable: !terminalCodes.has(code) } : {}),
  };
}

export async function checkReadiness() {
  // The harness renders these in order, under liveness.
  const checks = {
    database: describeCheck(await database()),
    modelConfiguration: describeCheck(modelConfiguration()),
    moderationConfiguration: describeCheck(moderationConfiguration()),
    artifactStorage: describeCheck(artifactStorage()),
  };
  const status = Object.values(checks).every((check) => check.status === "ready")
    ? "ready"
    : "not-ready";
  return { status, checks } as const;
}
