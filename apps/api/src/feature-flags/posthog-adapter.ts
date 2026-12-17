import { raLogger, redactedError } from "@oaknational/resource-adapter-logger";
import { PostHog } from "posthog-node";

import { featureFlagCatalogue, type FeatureFlagKey } from "./catalogue";
import type { FeatureFlagServiceType, FeatureFlagTarget } from "./types";

const log = raLogger("feature-flags");

const SIGNED_OUT_DISTINCT_ID = "signed-out";

/** How long a pause or rollout change can take to reach an instance. */
const DEFINITIONS_MAX_AGE_MS = 30_000;

const DEFINITIONS_PATH = "/flags/definitions";

type PostHogFetch = NonNullable<
  NonNullable<ConstructorParameters<typeof PostHog>[1]>["fetch"]
>;

type Clients = Readonly<{ remote: PostHog; local: PostHog | null }>;

let clients: Clients | null = null;
let definitionsLoadedAt = Number.NEGATIVE_INFINITY;
let lastReloadAt = Number.NEGATIVE_INFINITY;
let reloading: Promise<void> | null = null;

function markDefinitionsFresh(): void {
  definitionsLoadedAt = Date.now();
}

// A 304 confirms the cached definitions without firing localEvaluationFlagsLoaded.
const recordUnchangedDefinitions: PostHogFetch = async (url, options) => {
  const response = await fetch(url, options as RequestInit);
  if (response.status === 304 && new URL(url).pathname.endsWith(DEFINITIONS_PATH)) {
    markDefinitionsFresh();
  }
  return response;
};

function getClients(): Clients {
  if (!clients) {
    const apiKey = process.env.POSTHOG_API_KEY;
    if (!apiKey) {
      throw new Error(
        "POSTHOG_API_KEY is required whenever the PostHog adapter is selected, which happens when USE_POSTHOG=true or NODE_ENV=production. Set FEATURE_FLAG_TRANSPORT=in-memory to keep the in-memory flags outside a production deployment.",
      );
    }
    const host = process.env.POSTHOG_HOST ?? "https://eu.i.posthog.com";
    const secretKey = process.env.POSTHOG_SECRET_KEY;
    clients = {
      remote: new PostHog(apiKey, { host }),
      local: secretKey
        ? new PostHog(apiKey, {
            fetch: recordUnchangedDefinitions,
            featureFlagsPollingInterval: null,
            host,
            secretKey,
          })
        : null,
    };
    clients.local?.on("localEvaluationFlagsLoaded", markDefinitionsFresh);
  }
  return clients;
}

function definitionsAreFresh(): boolean {
  return Date.now() - definitionsLoadedAt < DEFINITIONS_MAX_AGE_MS;
}

/**
 * The SDK's poller runs on a timer, which does not fire while a serverless
 * instance is frozen, so definitions are reloaded on demand.
 */
async function evaluatingClient({ remote, local }: Clients): Promise<PostHog> {
  if (local === null) {
    return remote;
  }
  if (!definitionsAreFresh() && Date.now() - lastReloadAt >= DEFINITIONS_MAX_AGE_MS) {
    lastReloadAt = Date.now();
    reloading = local.reloadFeatureFlags().finally(() => {
      reloading = null;
    });
  }
  await reloading;
  return definitionsAreFresh() ? local : remote;
}

export class PostHogFeatureFlagAdapter implements FeatureFlagServiceType {
  private readonly clients: Clients;

  constructor() {
    this.clients = getClients();
  }

  /**
   * A partial rollout's release condition matches `signed_in`, which keeps
   * signed-out callers out of it.
   */
  private async evaluate(target: FeatureFlagTarget) {
    const client = await evaluatingClient(this.clients);
    return client.evaluateFlags(target?.teacherId ?? SIGNED_OUT_DISTINCT_ID, {
      personProperties: { signed_in: target !== null },
    });
  }

  public async isEnabled(
    flag: FeatureFlagKey,
    target: FeatureFlagTarget,
  ): Promise<boolean> {
    try {
      const featureFlagEvaluationsSnapshot = await this.evaluate(target);

      return featureFlagEvaluationsSnapshot.isEnabled(flag);
    } catch (error) {
      log.error(redactedError(error, new Error("PostHog flag evaluation failed.")), {
        report: true,
      });
      return false;
    }
  }

  public async getEnabledFlags(target: FeatureFlagTarget): Promise<FeatureFlagKey[]> {
    try {
      const featureFlagEvaluationsSnapshot = await this.evaluate(target);

      return Object.keys(featureFlagCatalogue).filter((flag) =>
        featureFlagEvaluationsSnapshot.isEnabled(flag as FeatureFlagKey),
      ) as FeatureFlagKey[];
    } catch (error) {
      log.error(redactedError(error, new Error("PostHog flag evaluation failed.")), {
        report: true,
      });
      return [];
    }
  }
}
