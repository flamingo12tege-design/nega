import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sw = readFileSync("public/sw.js", "utf8");

describe("service worker offline handling", () => {
  it("never fabricates a 503 JavaScript body for a missing asset", () => {
    expect(sw).not.toMatch(/application\/javascript/);
    expect(sw).toMatch(/return Response\.error\(\)/);
  });

  it("only caches the home document for offline navigation reuse", () => {
    expect(sw).toMatch(/url\.pathname === "\/" && isHtml\(response\)/);
    expect(sw).toMatch(/caches\s*\.match\(HOME_CACHE_KEY\)/);
  });

  it("serves a standalone offline page instead of a different route's HTML", () => {
    expect(sw).toMatch(/offlinePage\(\)/);
    expect(sw).toMatch(/You're offline/);
  });
});
