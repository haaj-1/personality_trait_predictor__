import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_SESSIONS, readSession, resetSessionCache, sessionAnswers, writeSession } from "@/lib/test-session";

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe("test session store", () => {
  beforeEach(() => {
    (globalThis as unknown as { window: unknown }).window = { sessionStorage: new MemoryStorage() };
    resetSessionCache();
  });
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
    resetSessionCache();
  });

  it("returns answers only for the same session id and length", () => {
    writeSession({ id: "abc123", length: "quick", base: 0, answers: { 2: 5, 17: 1 } });
    expect(sessionAnswers("abc123", "quick")).toEqual({ 2: 5, 17: 1 });
    expect(sessionAnswers("zzz999", "quick")).toBeNull();
    expect(sessionAnswers("abc123", "full")).toBeNull();
    expect(sessionAnswers(null, "quick")).toBeNull();
  });

  it("survives losing the in-memory copy (a reload) via sessionStorage", () => {
    writeSession({ id: "abc123", length: "quick", base: 3, answers: { 2: 4 } });
    resetSessionCache();
    expect(readSession("abc123")).toEqual({ id: "abc123", length: "quick", base: 3, answers: { 2: 4 } });
  });

  it("keeps earlier sessions when a new test starts in the same tab", () => {
    writeSession({ id: "quick1", length: "quick", base: 0, answers: { 2: 4 } });
    writeSession({ id: "full22", length: "full", base: 20, answers: { 2: 4, 17: 3 } });
    resetSessionCache();
    expect(readSession("quick1")).toEqual({ id: "quick1", length: "quick", base: 0, answers: { 2: 4 } });
    expect(readSession("full22")?.base).toBe(20);
    // updating an existing session replaces it in place
    writeSession({ id: "quick1", length: "quick", base: 0, answers: { 2: 4, 17: 1 } });
    expect(sessionAnswers("quick1", "quick")).toEqual({ 2: 4, 17: 1 });
  });

  it("remembers only the most recent sessions", () => {
    for (let i = 0; i < MAX_SESSIONS + 2; i++) writeSession({ id: `s${i}`, length: "quick", base: 0, answers: {} });
    expect(readSession("s0")).toBeNull();
    expect(readSession("s1")).toBeNull();
    expect(readSession(`s${MAX_SESSIONS + 1}`)).not.toBeNull();
    expect(readSession("s2")).not.toBeNull();
  });

  it("treats unreadable storage as no session", () => {
    (globalThis as unknown as { window: unknown }).window = {
      sessionStorage: {
        getItem() {
          throw new Error("blocked");
        },
        setItem() {
          throw new Error("blocked");
        },
      },
    };
    resetSessionCache();
    expect(readSession("a")).toBeNull();
    writeSession({ id: "a", length: "quick", base: 0, answers: {} });
    expect(readSession("a")?.id).toBe("a");
  });
});
