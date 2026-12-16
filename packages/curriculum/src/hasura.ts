import type { ResolvedOakCurriculumConfig } from "./config.js";
import { hasuraDiagnostics } from "./diagnostics.js";
import { CurriculumError } from "./errors.js";
import { fetchWithTimeout } from "./fetch-with-timeout.js";

export type HasuraGraphQLRequest = Readonly<{
  query: string;
  variables: Record<string, unknown>;
}>;

export async function executeHasuraQuery(
  config: ResolvedOakCurriculumConfig,
  request: HasuraGraphQLRequest,
): Promise<unknown> {
  const payload = await fetchWithTimeout(
    config.endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(request),
    },
    config.timeoutMs,
    async (response) => {
      if (!response.ok) {
        throw new CurriculumError(
          `Oak's curriculum endpoint answered ${response.status}`,
          {
            code: "upstream-unavailable",
            diagnostics: { httpStatus: response.status },
          },
        );
      }

      return (await response.json()) as unknown;
    },
  );

  // GraphQL can report query failures in a 200 response.
  if (
    typeof payload === "object" &&
    payload !== null &&
    "errors" in payload &&
    Array.isArray(payload.errors) &&
    payload.errors.length > 0
  ) {
    throw new CurriculumError("Oak's curriculum endpoint reported a query failure.", {
      code: "upstream-unavailable",
      diagnostics: hasuraDiagnostics(payload.errors[0]),
    });
  }
  return payload;
}
