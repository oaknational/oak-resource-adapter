import { readdirSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { devRoutesEnabled } from "./dev-routes";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("devRoutesEnabled", () => {
  it("is closed when the variable is absent", () => {
    expect(devRoutesEnabled()).toBe(false);
  });

  it.each(["1", "true", "TRUE", " yes ", "on"])("opens for %j", (value) => {
    vi.stubEnv("ENABLE_DEV_ROUTES", value);

    expect(devRoutesEnabled()).toBe(true);
  });

  // A truthy-string check would open the routes for every one of these.
  it.each(["", "0", "false", "no", "off", "disabled"])(
    "stays closed for %j",
    (value) => {
      vi.stubEnv("ENABLE_DEV_ROUTES", value);

      expect(devRoutesEnabled()).toBe(false);
    },
  );

  it("stays closed in production whatever the flag says", () => {
    vi.stubEnv("ENABLE_DEV_ROUTES", "1");
    vi.stubEnv("VERCEL_ENV", "production");

    expect(devRoutesEnabled()).toBe(false);
  });
});

describe("app/dev", () => {
  // Production builds drop the dev.ts page extension; anything else under
  // app/dev ships to production.
  it("holds only .dev.ts files", () => {
    const files = readdirSync(new URL("../app/dev", import.meta.url), {
      recursive: true,
      withFileTypes: true,
    }).filter((entry) => entry.isFile());

    expect(files.length).toBeGreaterThan(0);
    expect(
      files.map((file) => file.name).filter((name) => !name.endsWith(".dev.ts")),
    ).toEqual([]);
  });
});
