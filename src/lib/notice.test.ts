import { beforeEach, describe, expect, it } from "vitest";
import { markNoticeShown, shouldShowNotice } from "./notice";

const KEY = "cas.notice.seen";

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

describe("notice schedule", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("shows the notice when it has never been dismissed", () => {
    expect(shouldShowNotice()).toBe(true);
  });

  it("hides the notice again after it is dismissed today", () => {
    markNoticeShown();
    expect(shouldShowNotice()).toBe(false);
  });

  it("shows the notice again on a later day", () => {
    markNoticeShown();
    localStorage.setItem(KEY, "2020-1-1");
    expect(shouldShowNotice()).toBe(true);
  });

  it("treats a corrupt stored value as unseen", () => {
    localStorage.setItem(KEY, "not-a-date");
    expect(shouldShowNotice()).toBe(true);
  });

  it("ignores storage failures instead of crashing", () => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error("blocked");
    };
    try {
      expect(shouldShowNotice()).toBe(true);
    } finally {
      Storage.prototype.getItem = original;
    }
  });

  it("records today as the seen day", () => {
    markNoticeShown();
    expect(localStorage.getItem(KEY)).toBe(today());
  });
});
