import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { signOut: () => mocks.signOut() },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => mocks.maybeSingle() }),
      }),
    }),
  },
}));

import { verifyAccountProfile } from "./account-profile";

describe("verifyAccountProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue({ error: null });
  });

  it("signs out a user whose profile was deleted", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    expect(await verifyAccountProfile("user-orphan")).toBe("missing");
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  it("keeps a user signed in when the profile exists", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id: "user-1" }, error: null });

    expect(await verifyAccountProfile("user-1")).toBe("active");
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("does not sign out when the profile lookup fails", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: null,
      error: { message: "network unavailable" },
    });

    expect(await verifyAccountProfile("user-1")).toBe("error");
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});
