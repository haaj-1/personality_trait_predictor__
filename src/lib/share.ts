import type { Answers } from "./model";

/**
 * Answers travel in the URL hash as one character per item, in item-index
 * order (0..49): "1".."5" for an answer, "0" for unanswered. Trailing zeros
 * are trimmed. Keyed by item index (not question order) so links survive a
 * retrained model with a different order. The hash never reaches a server.
 */
export const ITEM_COUNT = 50;

export function encodeAnswers(answers: Answers): string {
  let s = "";
  for (let i = 0; i < ITEM_COUNT; i++) {
    const a = answers[i];
    s += Number.isInteger(a) && a >= 1 && a <= 5 ? String(a) : "0";
  }
  return s.replace(/0+$/, "");
}

export function decodeAnswers(code: string): Record<number, number> {
  const out: Record<number, number> = {};
  const clean = code.trim().slice(0, ITEM_COUNT);
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i) - 48;
    if (c >= 1 && c <= 5) out[i] = c;
  }
  return out;
}

/** Build a hash fragment like "#a=3412...". */
export function answersToHash(answers: Answers): string {
  return `#a=${encodeAnswers(answers)}`;
}

/** Parse "#a=..." (or "a=..."); returns null if there is no answer payload. */
export function answersFromHash(hash: string): Record<number, number> | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const a = params.get("a");
  if (!a || !/^[0-5]+$/.test(a)) return null;
  return decodeAnswers(a);
}
