import {
  createTRPCClient,
  httpBatchLink,
  routerType,
  TRPCClientError,
  type TRPCClient,
} from "@trpc/client";
import {
  resourceAdapterApiContractVersion,
  resourceAdapterApiContractVersionHeader,
} from "@oaknational/resource-adapter-contracts";
import type { InternalRouter } from "@oaknational/resource-adapter-contracts/internal/server";
import type { HostRouter } from "@oaknational/resource-adapter-contracts/server";

import { ResourceAdapterApiError } from "./errors.js";
import type { GetToken } from "./publicTypes.js";

export type ResourceAdapterPublicApiClient = TRPCClient<HostRouter>;
export type ResourceAdapterInternalApiClient = TRPCClient<InternalRouter>;

export type CreateResourceAdapterClientOptions = Readonly<{
  apiBaseUrl: string;
  getToken: GetToken;
}>;

function normalizeApiBaseUrl(url: string): string {
  let normalized = url.trim();
  while (normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }

  if (!normalized) {
    throw new ResourceAdapterApiError(
      "apiBaseUrl must be a non-empty absolute http(s) URL.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new ResourceAdapterApiError(
      "apiBaseUrl must be a valid absolute http(s) URL.",
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ResourceAdapterApiError("apiBaseUrl must use http or https.");
  }

  if (/\/trpc(\/|$)/.test(parsed.pathname)) {
    throw new ResourceAdapterApiError(
      "apiBaseUrl must be the API origin without a /trpc path; the package appends its own.",
    );
  }

  return normalized;
}

type CreateLinkOptions = Readonly<{
  extraHeaders?: Readonly<Record<string, string>>;
  getToken: GetToken;
  url: string;
}>;

function createLinkOptions({ extraHeaders, getToken, url }: CreateLinkOptions) {
  return {
    headers: async () => {
      const token = await getToken();

      return {
        ...extraHeaders,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
    },
    methodOverride: "POST" as const,
    url,
  };
}

/**
 * Creates a typed tRPC client for the public API (capabilities).
 * Includes the contract version header.
 */
export function createResourceAdapterClient({
  apiBaseUrl,
  getToken,
}: CreateResourceAdapterClientOptions): ResourceAdapterPublicApiClient {
  const base = normalizeApiBaseUrl(apiBaseUrl);
  return createTRPCClient({
    router: routerType<HostRouter>(),
    links: [
      httpBatchLink(
        createLinkOptions({
          getToken,
          url: `${base}/trpc/v1`,
          extraHeaders: {
            [resourceAdapterApiContractVersionHeader]: String(
              resourceAdapterApiContractVersion,
            ),
          },
        }),
      ),
    ],
  });
}

/**
 * Creates a typed tRPC client for UI-private procedures.
 * Does not include the contract version header (internal APIs are unversioned).
 */
export function createResourceAdapterInternalClient({
  apiBaseUrl,
  getToken,
}: CreateResourceAdapterClientOptions): ResourceAdapterInternalApiClient {
  const base = normalizeApiBaseUrl(apiBaseUrl);
  return createTRPCClient({
    router: routerType<InternalRouter>(),
    links: [
      httpBatchLink(createLinkOptions({ getToken, url: `${base}/trpc/internal` })),
    ],
  });
}

const READ_TIMEOUT_MS = 10_000;

class ReadTimeoutError extends Error {}

async function readWithin<T>(
  read: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await read(controller.signal);
  } catch (error) {
    throw timedOut ? new ReadTimeoutError("The request timed out.") : error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Abandons a read that has not answered in time and sends it once more, so one
 * stalled request cannot leave the launcher loading indefinitely.
 */
export async function readWithRetry<T>(
  read: (signal: AbortSignal) => Promise<T>,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<T> {
  try {
    return await readWithin(read, timeoutMs);
  } catch (error) {
    if (!(error instanceof ReadTimeoutError)) {
      throw error;
    }
    return readWithin(read, timeoutMs);
  }
}

export async function callApi<T>(
  message: string,
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof ResourceAdapterApiError) {
      throw error;
    }
    throw new ResourceAdapterApiError(
      message,
      error instanceof TRPCClientError ? error.data?.httpStatus : undefined,
    );
  }
}

export async function fetchResourceArtifact({
  apiBaseUrl,
  getToken,
  artifactId,
  signal,
}: CreateResourceAdapterClientOptions & { artifactId: string; signal: AbortSignal }) {
  const token = await getToken();
  signal.throwIfAborted();
  if (!token)
    throw new ResourceAdapterApiError("Sign in again to download this file.", 401);
  const response = await fetch(
    `${normalizeApiBaseUrl(apiBaseUrl)}/resource-artifacts/${encodeURIComponent(artifactId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal,
    },
  );
  if (!response.ok)
    throw new ResourceAdapterApiError(
      "The file could not be downloaded.",
      response.status,
    );
  const blob = await response.blob();
  signal.throwIfAborted();
  return { blob, contentDisposition: response.headers.get("content-disposition") };
}
