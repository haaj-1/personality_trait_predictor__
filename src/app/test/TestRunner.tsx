"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LengthPicker } from "@/components/LengthPicker";
import { Mark } from "@/components/Logo";
import { ANSWER_OPTIONS, LENGTHS, MIN_ANSWERS, TRAITS, type LengthId } from "@/data/content";
import { pushHash, replaceHash, useHash, useIsClient } from "@/lib/hash-store";
import { answeredPrefixLength, meanRmse, type Answers } from "@/lib/model";
import { runtimeModel as model } from "@/lib/runtime-model";
import { answersToHash, decodeAnswers, encodeAnswers } from "@/lib/share";
import { lengthOptions } from "@/lib/stats";
import { newSessionId, readSession, sessionAnswers, writeSession } from "@/lib/test-session";

/** How long the chosen answer stays on screen, fully selected, before the next statement. */
const CONFIRM_MS = 450;
const TOTAL = model.order.length;

type State = {
  length: LengthId | null;
  target: number;
  answers: Record<number, number>;
  cursor: number;
  /** Session id from the hash (`s=`), null at an entry point (a link or the chooser). */
  session: string | null;
  /** The answer code as it appears in the hash (may lag behind `answers`). */
  hashCode: string;
};

/**
 * Hash -> state. Answers are the hash's answers plus, for the same session,
 * every answer stored for this tab (see lib/test-session): an older history
 * entry only knows the answers it was pushed with, the store knows them all.
 */
function parse(hash: string): State {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const def = LENGTHS.find((l) => l.id === p.get("length"));
  const a = p.get("a");
  const fromHash = a && /^[0-5]+$/.test(a) ? decodeAnswers(a) : {};
  const length: LengthId | null = def?.id ?? (answeredPrefixLength(model, fromHash) > 0 ? "full" : null);
  const session = p.get("s") || null;
  const stored = length ? sessionAnswers(session, length) : null;
  const answers = stored ? { ...fromHash, ...stored } : fromHash;
  const answered = answeredPrefixLength(model, answers);
  const target = def ? Math.max(def.k, answered) : TOTAL;
  const q = Number(p.get("q"));
  const maxCursor = Math.min(answered, target - 1);
  const cursor = Number.isInteger(q) && p.has("q") && q >= 0 && q <= maxCursor ? q : maxCursor;
  return { length, target, answers, cursor, session, hashCode: encodeAnswers(fromHash) };
}

function toHash(s: { length: LengthId; answers: Answers; cursor: number; session: string }) {
  const code = encodeAnswers(s.answers);
  return `#length=${s.length}${code ? `&a=${code}` : ""}&q=${s.cursor}&s=${s.session}`;
}

export function TestRunner() {
  const isClient = useIsClient();
  const hash = useHash();
  const state = useMemo(() => parse(hash), [hash]);

  useEffect(() => {
    // On a client-side navigation the first render can still see the previous page's hash;
    // act only on the live one (the hash store re-renders once the URL has settled).
    if (!state.length || window.location.hash !== hash) return;
    const stored = readSession(state.session);
    if (stored && stored.length === state.length) {
      // An older history entry (browser Back / Forward): put every answer back into the link.
      if (encodeAnswers(state.answers) !== state.hashCode) {
        replaceHash(toHash({ length: state.length, answers: state.answers, cursor: state.cursor, session: stored.id }));
      }
      return;
    }
    // Entry point, or a link from another tab (or a session this tab has forgotten): start a session.
    const id = state.session ?? newSessionId();
    writeSession({ id, length: state.length, base: state.cursor, answers: state.answers });
    if (!state.session) {
      replaceHash(toHash({ length: state.length, answers: state.answers, cursor: state.cursor, session: id }));
    }
  }, [hash, state]);

  if (!isClient) return <div className="min-h-dvh" aria-busy="true" />;
  if (!state.length) return <Chooser />;
  if (!state.session) return <div className="min-h-dvh" aria-busy="true" />;
  return <Questions key={state.session} state={state as State & { length: LengthId; session: string }} />;
}

function Chooser() {
  const options = useMemo(() => lengthOptions(model), []);
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar />
      <main id="main" className="mx-auto w-full max-w-[1240px] flex-1 px-5 pb-20 pt-10 sm:px-8 md:pt-16">
        <p className="kicker">Before you start</p>
        <h1 className="font-display mt-5 max-w-4xl text-[clamp(2.7rem,6.4vw,5.6rem)] leading-[0.95] tracking-[-0.02em]">
          How deep do you <em className="text-ink-2">want to go?</em>
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-2">
          Describe yourself as you generally are now, not as you wish to be. Answer quickly; first instincts are
          usually the most accurate. You can stop early once you have answered {MIN_ANSWERS}.
        </p>
        <div className="mt-12">
          <LengthPicker options={options} headingLevel="h2" onPick={(id) => pushHash(`#length=${id}`)} />
        </div>
      </main>
    </div>
  );
}

function TopBar({ children }: { children?: React.ReactNode }) {
  return (
    <header className="relative z-10">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2.5 rounded-full pr-2" aria-label="Leave the test and go home">
          <Mark />
          <span className="font-display hidden text-[1.45rem] leading-none sm:inline">Fivefold</span>
        </Link>
        {children}
      </div>
    </header>
  );
}

function Questions({ state }: { state: State & { length: LengthId; session: string } }) {
  const router = useRouter();
  const { answers, cursor, target, length, session } = state;
  const answered = answeredPrefixLength(model, answers);
  const item = model.items[model.order[cursor]];
  const current = answers[item.index];

  // The answer being confirmed, tied to the question it was given on: if the
  // question changes underneath (browser Back), it no longer applies.
  const [pending, setPending] = useState<{ cursor: number; value: number } | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  // Roving tab stop inside the answer group: the option that last had focus on this question.
  const [roving, setRoving] = useState<{ cursor: number; index: number } | null>(null);
  const timer = useRef<number | null>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Leaving a question (any way, including browser Back) cancels its pending auto-advance.
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
    },
    [cursor],
  );

  const finish = useCallback(
    (a: Answers) => {
      router.push(`/results${answersToHash(a)}`);
    },
    [router],
  );

  const go = useCallback(
    (nextCursor: number, a: Answers = answers) => {
      setDirection(nextCursor >= cursor ? 1 : -1);
      const hash = toHash({ length, answers: a, cursor: nextCursor, session });
      if (nextCursor > cursor) pushHash(hash);
      else replaceHash(hash);
    },
    [answers, cursor, length, session],
  );

  const busy = pending !== null && pending.cursor === cursor;
  const choose = useCallback(
    (value: number) => {
      if (busy) return;
      const next = { ...answers, [item.index]: value };
      const stored = readSession(session);
      writeSession({ id: session, length, base: stored ? stored.base : cursor, answers: next });
      setPending({ cursor, value });
      replaceHash(toHash({ length, answers: next, cursor, session }));
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setPending(null);
        // Only advance if the page is still on this question of this session.
        const live = parse(window.location.hash);
        if (live.cursor !== cursor || live.session !== session) return;
        if (cursor + 1 >= target) finish(next);
        else go(cursor + 1, next);
      }, CONFIRM_MS);
    },
    [answers, busy, cursor, finish, go, item.index, length, session, target],
  );

  const back = useCallback(() => {
    if (cursor === 0) return;
    // Going back during the brief confirm cancels the auto-advance (the answer is kept).
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setPending(null);
    setDirection(-1);
    const stored = readSession(session);
    if (stored && cursor > stored.base) {
      // The previous history entry is the previous question: step back through
      // history, so browser Back afterwards keeps moving back too.
      window.history.back();
    } else {
      // First entry of this session (e.g. opened from a link at question n).
      if (stored) writeSession({ ...stored, base: cursor - 1 });
      go(cursor - 1);
    }
  }, [cursor, go, session]);

  const complete = answered >= target;
  const forward = useCallback(() => {
    if (busy || !current) return;
    if (cursor + 1 < target && cursor + 1 <= answered) go(cursor + 1);
    else if (complete) finish(answers);
  }, [answered, answers, busy, complete, current, cursor, finish, go, target]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A held key auto-repeats: answer (or move) once per press, never across questions.
      if (e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (/^[1-5]$/.test(e.key)) {
        e.preventDefault();
        choose(Number(e.key));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        forward();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back, choose, forward]);

  const rmse = meanRmse(model, answered);
  const rmse0 = meanRmse(model, 0);
  const precision = Math.max(0, Math.min(1, 1 - rmse / rmse0));
  const canFinish = answered >= MIN_ANSWERS && answered < target;
  const shown = busy && pending ? pending.value : current;
  const shownIndex = ANSWER_OPTIONS.findIndex((o) => o.value === shown);
  const tabStop = roving?.cursor === cursor ? roving.index : Math.max(0, shownIndex);

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar>
        <div className="flex items-center gap-5 sm:gap-8">
          <p className="font-mono text-sm tabular text-ink-2" aria-live="polite">
            <span className="sr-only">Question </span>
            <span className="text-ink">{String(cursor + 1).padStart(2, "0")}</span>
            <span className="text-ink-3"> / {target}</span>
          </p>
          <div className="w-[7.5rem] sm:w-44" data-testid="precision">
            <div className="flex items-baseline justify-between font-mono text-[0.7rem] uppercase tracking-[0.12em] text-ink-3">
              <span>Precision</span>
              <span className="tabular normal-case tracking-normal text-ink" title="Typical error of your scores, in points on the 1–5 scale">
                {rmse === 0 ? "exact" : `±${rmse.toFixed(2)}`}
              </span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-paper-3">
              <div
                className="h-full rounded-full transition-[width] duration-700 ease-out"
                style={{
                  width: `${precision * 100}%`,
                  background: "linear-gradient(90deg, var(--ext), var(--est), var(--agr), var(--csn), var(--opn))",
                }}
              />
            </div>
          </div>
        </div>
      </TopBar>

      {/* progress: one segment per statement; the current one is taller, in its trait's colour */}
      <div
        className="mx-auto flex h-[5px] w-full max-w-[1240px] items-center gap-[3px] px-5 sm:px-8"
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(answered, target)}
      >
        {Array.from({ length: target }, (_, i) => (
          <span
            key={i}
            data-current={i === cursor ? "true" : undefined}
            className={`flex-1 rounded-full transition-colors duration-300 ${
              i === cursor
                ? `trait-${TRAITS[item.trait].key} h-[5px] bg-trait`
                : i < answered || answers[model.order[i]]
                  ? "h-[3px] bg-ink"
                  : "h-[3px] bg-rule-strong"
            }`}
          />
        ))}
      </div>

      <main id="main" className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col px-5 pb-8 pt-8 sm:px-8 md:justify-center md:pb-16">
        <div className="relative min-h-[9.5rem] sm:min-h-[12rem] md:min-h-[13.5rem]">
          {/* Keyed per question: a fresh statement fades in (CSS, see .q-enter) and its heading takes focus. */}
          <div key={cursor} className="q-enter" style={{ "--q-dir": direction } as React.CSSProperties}>
            <p className="kicker">
              Statement {String(cursor + 1).padStart(2, "0")}
              <span className="hidden sm:inline"> · How well does this describe you?</span>
            </p>
            <StatementHeading text={item.text} />
            {cursor === 0 && (
              <p className="mt-4 max-w-xl text-ink-3">Describe yourself as you generally are now, not as you wish to be.</p>
            )}
          </div>
        </div>

        <div
          className="mt-8 grid gap-2.5 md:mt-12 md:grid-cols-5 md:gap-3"
          role="radiogroup"
          aria-labelledby="statement"
          onKeyDown={(e) => {
            // Roving focus inside the group with ↑ / ↓ (← → stay "previous / next question").
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const at = optionRefs.current.findIndex((el) => el === document.activeElement);
            const next = ((at < 0 ? tabStop : at) + (e.key === "ArrowDown" ? 1 : -1) + 5) % 5;
            setRoving({ cursor, index: next });
            optionRefs.current[next]?.focus();
          }}
        >
          {ANSWER_OPTIONS.map((o, oi) => {
            const selected = shown === o.value;
            const dot = [34, 26, 18, 26, 34][o.value - 1];
            return (
              <button
                key={o.value}
                type="button"
                ref={(el) => {
                  optionRefs.current[oi] = el;
                }}
                onClick={() => choose(o.value)}
                onFocus={() => setRoving({ cursor, index: oi })}
                role="radio"
                aria-checked={selected}
                tabIndex={oi === tabStop ? 0 : -1}
                aria-keyshortcuts={String(o.value)}
                data-value={o.value}
                className={`group relative flex min-h-[3.6rem] items-center gap-4 rounded-2xl border px-4 text-left transition-transform duration-150 active:scale-[0.98] md:min-h-[9.5rem] md:flex-col md:items-center md:justify-start md:gap-4 md:px-3 md:pt-8 md:text-center ${
                  selected
                    ? "border-ink bg-ink text-paper"
                    : "border-rule-strong bg-card/70 text-ink hover:-translate-y-0.5 hover:border-ink hover:bg-card"
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center md:h-10 md:w-10" aria-hidden>
                  <span
                    className={`flex items-center justify-center rounded-full border-[1.5px] ${
                      selected ? "border-paper bg-paper text-ink" : "border-ink-3 group-hover:border-ink"
                    }`}
                    style={{ width: dot, height: dot }}
                  >
                    {selected && (
                      <svg viewBox="0 0 16 16" width={Math.max(10, dot * 0.5)} height={Math.max(10, dot * 0.5)}>
                        <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </span>
                </span>
                <span className="flex-1 text-[1.02rem] leading-tight md:flex-none md:text-[0.98rem]">{o.label}</span>
                <span
                  className={`font-mono text-xs tabular md:absolute md:right-3 md:top-2.5 ${selected ? "text-paper/70" : "text-ink-3"}`}
                  aria-hidden
                >
                  {o.value}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={back}
            disabled={cursor === 0}
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-ink-2 hover:text-ink disabled:opacity-35"
          >
            <span aria-hidden>←</span> Back
          </button>
          {/* Only where there is a keyboard-and-mouse setup, not on touch tablets. */}
          <p className="hidden font-mono text-xs text-ink-3 md:[@media(hover:hover)_and_(pointer:fine)]:block">
            Keys <Kbd>1</Kbd>–<Kbd>5</Kbd> to answer · <Kbd>←</Kbd> <Kbd>→</Kbd> to move
          </p>
          {complete ? (
            <button
              type="button"
              onClick={() => finish(answers)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-5 text-paper"
            >
              See results <span aria-hidden>→</span>
            </button>
          ) : canFinish ? (
            <button
              type="button"
              onClick={() => finish(answers)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-rule-strong px-5 text-ink hover:bg-paper-2"
            >
              Finish now with {answered} <span aria-hidden>→</span>
            </button>
          ) : (
            <span className="text-sm text-ink-3">
              {answered < MIN_ANSWERS ? `Finish early after ${MIN_ANSWERS}` : ""}
            </span>
          )}
        </div>
      </main>
    </div>
  );
}

/** The statement heading. Mounted fresh per question (its wrapper is keyed by
 * the question), so focusing on mount moves focus to the statement actually on
 * screen and screen readers announce it. */
function StatementHeading({ text }: { text: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      id="statement"
      className="font-display mt-5 max-w-[22ch] text-[clamp(2.5rem,6.6vw,5.6rem)] leading-[1.02] tracking-[-0.015em] outline-none"
    >
      {text}
    </h1>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-0.5 inline-flex min-w-5 items-center justify-center rounded-[5px] border border-rule-strong bg-card px-1 py-px font-mono text-[0.7rem] text-ink-2">
      {children}
    </kbd>
  );
}
