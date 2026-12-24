import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("home featured appliances", () => {
  it("shows VIP 1 and VIP 2 only on Home", () => {
    const home = readFileSync("src/routes/index.tsx", "utf8");
    expect(home).toMatch(/\.filter\(\(a\) => a\.tier <= 2\)/);
    expect(home).not.toMatch(/packages\.slice\(0, 4\)/);
  });

  it("keeps the full catalogue one tap away on the VIP page", () => {
    const home = readFileSync("src/routes/index.tsx", "utf8");
    expect(home).toMatch(
      /title="Featured Appliances"[\s\S]*?to="\/appliances"/,
    );
  });
});
