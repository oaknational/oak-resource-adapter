import { setErrorReporter } from "@oaknational/resource-adapter-logger";
import * as Sentry from "@sentry/nextjs";

import { isDeployment } from "../environment";

// Shared Sentry bootstrap for both server runtimes, invoked from the
// sentry.server.config / sentry.edge.config entry files that instrumentation.ts
// dynamically imports. Server-side only — the DSN is never exposed to the client.
export function initSentry(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) {
    // Hosted environments require a DSN; local production-mode servers do not.
    if (isDeployment()) {
      throw new Error("SENTRY_DSN is not set; Sentry cannot be initialized");
    }
    return;
  }

  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT,

    debug: false,
    tracesSampleRate: 0,
    // SDK defaults can capture request bodies, model inputs and outputs, and local variables.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
      stackFrameVariables: false,
    },
  });

  setErrorReporter((error, context, fingerprint) =>
    Sentry.captureException(error, {
      ...(context && { extra: context }),
      ...(fingerprint && { fingerprint: ["{{ default }}", ...fingerprint] }),
    }),
  );
}
