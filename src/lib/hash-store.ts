"use client";

import { useSyncExternalStore } from "react";

/**
 * The URL hash is the single source of truth for answers (on /test and
 * /results). It never leaves the browser. replaceState does not fire
 * "hashchange", so writes dispatch a custom event that subscribers hear too.
 */
const EVENT = "fivefold:hash";

function subscribe(cb: () => void) {
  window.addEventListener("hashchange", cb);
  window.addEventListener(EVENT, cb);
  window.addEventListener("popstate", cb);
  // Client-side navigations may set the URL just after mount; re-read once.
  const raf = window.requestAnimationFrame(cb);
  return () => {
    window.cancelAnimationFrame(raf);
    window.removeEventListener("popstate", cb);
    window.removeEventListener("hashchange", cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function useHash(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
}

/*
 * Writes go through the native history API with a state object that does NOT
 * carry Next's internal `__NA` marker. Next's app router patches
 * pushState / replaceState and, for such calls, copies its own state into the
 * entry and syncs its canonical URL to ours. Passing `window.history.state`
 * (which carries `__NA`) would skip that sync, and Next would later rewrite the
 * entry with its stale URL (e.g. after a popstate), dropping our changes.
 */

/** Replace the hash without adding a history entry or scrolling. */
export function replaceHash(hash: string) {
  const url = `${window.location.pathname}${window.location.search}${hash}`;
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(EVENT));
}

/** Set the hash as a new history entry (so browser Back returns to the previous one). */
export function pushHash(hash: string) {
  const url = `${window.location.pathname}${window.location.search}${hash}`;
  window.history.pushState(null, "", url);
  window.dispatchEvent(new Event(EVENT));
}

const noop = () => () => {};
/** false during SSR / hydration, true after — without setState-in-effect. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}
