import { describe, expect, it } from "vitest";

import { redactedError } from "./redacted-error.js";

describe("redactedError", () => {
  it("keeps local source locations after the entire multiline message", () => {
    const original = new Error("query\n    at /private-input.ts:1:1", {
      cause: new Error("secret"),
    });
    const frames = [
      "    at read (/app/src/read.ts:12:3)",
      "    at async file:///app/.next/server/chunks/[root]_abc.js:7:9",
    ];
    original.stack = [
      original.toString(),
      ...frames,
      "    at fetch (https://example.com/script.js?token=secret:1:2)",
      "    at /app/module.js?token=secret:1:2",
      "    at secret",
    ].join("\n");

    const safe = redactedError(original, new TypeError("Read failed"));
    expect(safe.stack).toBe(["TypeError: Read failed", ...frames].join("\n"));
    expect(safe.cause).toBeUndefined();
    expect(original.stack).toContain("private-input");
  });

  it("keeps the replacement stack when the original cannot be read reliably", () => {
    const changed = new Error("old message\n    at /secret.ts:1:1");
    void changed.stack;
    changed.message = "new message";
    const unreadable = Object.defineProperty(new Error(), "stack", {
      get() {
        throw new Error("secret");
      },
    });

    for (const original of [changed, unreadable, "secret", null]) {
      const safe = new Error("Read failed");
      const stack = safe.stack;
      expect(redactedError(original, safe).stack).toBe(stack);
    }
  });
});
