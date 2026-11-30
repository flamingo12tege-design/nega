/**
 * Once-per-day announcement schedule. The notice reappears on the next
 * calendar day after it was dismissed, so members see it on each day's
 * first app open without being nagged on reloads.
 */

const KEY = "cas.notice.seen";

/** Local calendar day as YYYY-M-D so the key never depends on time zone. */
function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function shouldShowNotice(): boolean {
  try {
    return localStorage.getItem(KEY) !== todayKey();
  } catch {
    // Storage unavailable (private mode, SSR): show rather than hide the notice.
    return true;
  }
}

export function markNoticeShown(): void {
  try {
    localStorage.setItem(KEY, todayKey());
  } catch {
    // Ignore storage failures; the notice simply shows again next load.
  }
}
