/**
 * - `unusable-identity`: the caller asked with a blank slug.
 * - `not-found`: Oak publishes nothing for this identity.
 * - `ambiguous-identity`: Oak publishes more than one answer and they disagree.
 * - `unavailable-resource`: the lesson publishes no such resource, or Oak holds none.
 * - `upstream-unavailable`: Oak is unreachable or refused the request.
 * - `timed-out`: Oak did not respond in time.
 * - `malformed-response`: Oak answered in a shape this package does not accept.
 */
export type CurriculumErrorCode =
  | "ambiguous-identity"
  | "malformed-response"
  | "not-found"
  | "timed-out"
  | "unavailable-resource"
  | "unusable-identity"
  | "upstream-unavailable";

export type CurriculumDiagnostics = Readonly<{
  httpStatus?: number;
  validationIssues?: readonly string[];
  hasuraCode?: string;
  hasuraPath?: string;
}>;

export class CurriculumError extends Error {
  readonly code: CurriculumErrorCode;
  readonly diagnostics: CurriculumDiagnostics;

  constructor(
    message: string,
    options: ErrorOptions & {
      code: CurriculumErrorCode;
      diagnostics?: CurriculumDiagnostics;
    },
  ) {
    super(message, options);
    this.name = "CurriculumError";
    this.code = options.code;
    this.diagnostics = options.diagnostics ?? {};
  }
}
