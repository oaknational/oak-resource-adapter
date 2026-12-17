import debug from "debug";

export { redactedError } from "./redacted-error.js";

if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_DEBUG) {
  debug.enable(process.env.NEXT_PUBLIC_DEBUG);
}

const debugBase = debug("ra");
// By default debug logs to stderr, we want to use stdout
debugBase.log = console.log.bind(console);

export type LoggerKey =
  | "ai"
  | "auth"
  | "capabilities"
  | "curriculum"
  | "feature-flags"
  | "harness"
  | "internal-api"
  | "jobs"
  | "moderation"
  | "transformations"
  | "usage";

type LogContext = Readonly<
  Record<string, string | number | boolean | readonly string[] | undefined>
>;
type LogErrorOptions = {
  report?: boolean;
  context?: LogContext;
  fingerprint?: readonly string[];
};
type ErrorReporter = (
  error: unknown,
  context?: LogContext,
  fingerprint?: readonly string[],
) => void;

const g = globalThis as { __raErrorReporter?: ErrorReporter };

/**
 * Register the error reporter used by `log.error(err, { report: true })`.
 */
export function setErrorReporter(fn: ErrorReporter): void {
  g.__raErrorReporter = fn;
}

export function resetErrorReporter(): void {
  delete g.__raErrorReporter;
}

/** DEBUG selects info logs by namespace, e.g. ra:ai. Warnings and errors are always visible. */
export function raLogger(childKey: LoggerKey) {
  const debugLogger = debugBase.extend(childKey);

  const tableLogger = (tabularData: unknown[], columns?: string[]) => {
    if (typeof console !== "undefined" && console.table) {
      console.table(tabularData, columns);
    }
  };
  return {
    info: debugLogger,
    warn: (message: string, context: LogContext) => {
      console.warn(message, context);
    },
    error: (error: unknown, opts?: LogErrorOptions) => {
      if (opts?.context === undefined) console.error(error);
      else console.error(error, opts.context);
      if (opts?.report && g.__raErrorReporter) {
        try {
          g.__raErrorReporter(error, opts.context, opts.fingerprint);
        } catch {
          // A broken reporter must never mask the original error path.
        }
      }
    },
    table: tableLogger,
  };
}
