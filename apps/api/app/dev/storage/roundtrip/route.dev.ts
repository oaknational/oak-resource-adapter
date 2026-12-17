import type { StorageRoundTripResponse } from "@oaknational/resource-adapter-dev-api-contracts";
import { raLogger, redactedError } from "@oaknational/resource-adapter-logger";
import {
  ArtifactStorageRoundTripError,
  roundTripArtifactStorage,
} from "@oaknational/resource-adapter-storage";
import { type NextRequest } from "next/server";

import { getCorsHeaders } from "@/cors";
import {
  createDevOptionsHandler,
  devRouteNotFound,
  devRoutesEnabled,
} from "@/dev-routes";
import { storageEnvironment } from "@/environment";

const allowedMethods = "POST, OPTIONS";
const log = raLogger("internal-api");

export const OPTIONS = createDevOptionsHandler(allowedMethods);

/**
 * Proves the whole credential chain from a deployment: the pool's condition, the
 * token exchange, the impersonation and the bucket grant.
 *
 * A failed round trip answers 200 with `status: "failed"`: Cloudflare replaces
 * the body of any 5xx on a thenational.academy domain.
 */
export async function POST(request: NextRequest): Promise<Response> {
  if (!devRoutesEnabled()) {
    return devRouteNotFound();
  }

  const headers = new Headers(getCorsHeaders(request, allowedMethods));
  headers.set("Cache-Control", "no-store");
  const environment = storageEnvironment();

  let body: StorageRoundTripResponse;
  try {
    body = {
      status: "ok",
      environment,
      ...(await roundTripArtifactStorage(environment)),
    };
  } catch (error) {
    log.error(redactedError(error, new Error("Storage round trip failed.")), {
      report: true,
      context: { environment },
    });

    body = {
      status: "failed",
      environment,
      message: error instanceof Error ? error.message : "Unknown failure.",
      ...(error instanceof ArtifactStorageRoundTripError
        ? {
            bucket: error.bucket,
            cleanupMessage: error.cleanupMessage,
            federated: error.federated,
            key: error.key,
          }
        : {}),
    };
  }
  return Response.json(body, { headers });
}
