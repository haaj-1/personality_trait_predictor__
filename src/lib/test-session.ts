/**
 * In-progress tests, kept per browser tab (sessionStorage, with an in-memory
 * copy) so that answers survive history traversal and remounts.
 *
 * The URL hash stays the shareable source of truth, but an older history
 * entry only knows the answers that existed when it was pushed. Every answer
 * is also written here, under a short session id that the test's hash
 * carries (`s=`), and the runner merges these answers into whatever entry the
 * browser restores. Answers are never lost by going back.
 *
 * Sessions are keyed by id and the last few are kept, so starting another
 * test in the same tab (e.g. "Sharpen this result") does not overwrite an
 * earlier one: a history entry that carries an older `s=` still restores its
 * own answers and `base`.
 *
 * `base` is the question index of the session's first history entry. Every
 * entry above it was pushed by stepping forward one question, so for any
 * cursor > base the previous history entry is the previous question.
 */
export type TestSession = {
  id: string;
  length: string;
  base: number;
  answers: Record<number, number>;
};

const KEY = "fivefold:test-sessions";
/** How many sessions a tab remembers (most recently written first). */
export const MAX_SESSIONS = 5;
let cache: TestSession[] | undefined;

function isSession(x: unknown): x is TestSession {
  const s = x as TestSession | null;
  return !!s && typeof s.id === "string" && typeof s.length === "string" && !!s.answers && typeof s.answers === "object";
}

function load(): TestSession[] {
  if (cache !== undefined) return cache;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    cache = Array.isArray(parsed) ? parsed.filter(isSession).slice(0, MAX_SESSIONS) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** The stored session with this id, or null. */
export function readSession(id: string | null): TestSession | null {
  if (!id) return null;
  return load().find((s) => s.id === id) ?? null;
}

/** Insert or replace a session; it becomes the most recent, and the oldest beyond MAX_SESSIONS is dropped. */
export function writeSession(s: TestSession) {
  cache = [s, ...load().filter((x) => x.id !== s.id)].slice(0, MAX_SESSIONS);
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Storage blocked (private mode, quota): the in-memory copy still works for this page.
  }
}

/** The stored answers for session `id`, or null if the tab holds no such session for this length. */
export function sessionAnswers(id: string | null, length: string): Record<number, number> | null {
  const s = readSession(id);
  return s && s.length === length ? s.answers : null;
}

export function newSessionId(): string {
  return Math.random().toString(36).slice(2, 8).padEnd(6, "0");
}

/** Test-only: forget the in-memory copy. */
export function resetSessionCache() {
  cache = undefined;
}
