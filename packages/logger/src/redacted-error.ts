// V8 includes the complete message before the frames. A multiline query parameter
// can itself look like a frame, so only inspect what follows the exact header.
function sourceFrames(original: unknown): string[] {
  try {
    if (!(original instanceof Error)) return [];
    const stack = original.stack;
    const header = `${Error.prototype.toString.call(original)}\n`;
    if (!stack?.startsWith(header)) return [];

    return stack
      .slice(header.length)
      .split("\n")
      .filter((line) =>
        /^ {4}at (?:async )?(?:(?:new )?[\w.$<>]+ \()?(?:file:\/\/)?\/[\w./@+[\]-]+\.[cm]?[jt]sx?:\d+:\d+\)?$/.test(
          line,
        ),
      );
  } catch {
    return [];
  }
}

/** Supply a fresh error without a cause. Only local source frames cross the boundary. */
export function redactedError<T extends Error>(original: unknown, replacement: T): T {
  const frames = sourceFrames(original);
  if (frames.length > 0) {
    replacement.stack = [replacement.toString(), ...frames].join("\n");
  }
  return replacement;
}
