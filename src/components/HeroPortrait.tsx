"use client";

import { useEffect, useRef, useState } from "react";
import { TRAITS } from "@/data/content";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { Radar } from "./Radar";

/** Illustrative profiles only (not real people). */
const PROFILES = [
  [78, 34, 61, 42, 88],
  [22, 63, 80, 74, 47],
  [55, 18, 39, 90, 30],
  [86, 52, 72, 25, 66],
  [35, 41, 55, 58, 79],
];
const STEP_MS = 3800;
const TWEEN_MS = 1400;
/** easeOutQuint, close to cubic-bezier(0.22, 1, 0.36, 1). */
const ease = (t: number) => 1 - (1 - t) ** 5;

/**
 * Cycles through example profiles. Cycling stops while the user has paused it,
 * while the pointer or focus is on it, while it is off screen, and entirely
 * under prefers-reduced-motion (WCAG 2.2.2). The dots show which example is
 * drawn and jump to it.
 */
export function HeroPortrait() {
  const reduce = useReducedMotion();
  const [values, setValues] = useState<number[]>(PROFILES[0]);
  const current = useRef<number[]>(PROFILES[0]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const running = !reduce && !paused && !hovered && visible;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % PROFILES.length), STEP_MS);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    const from = current.current;
    const target = PROFILES[index];
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = reduce ? 1 : Math.min(1, (now - start) / TWEEN_MS);
      const next = from.map((f, i) => f + (target[i] - f) * ease(t));
      current.current = next;
      setValues(next);
      if (t < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [index, reduce]);

  return (
    <div
      ref={root}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHovered(false);
      }}
    >
      <Radar
        className="h-auto w-full"
        title={`Example Big Five profile ${index + 1} of ${PROFILES.length}, drawn as a pentagon`}
        data={TRAITS.map((t, i) => ({
          key: t.key,
          name: t.name,
          value: values[i],
          band: [Math.max(0, values[i] - 11), Math.min(100, values[i] + 11)],
        }))}
      />
      <div className="mt-1 flex items-center justify-center gap-1">
        <div className="flex items-center" role="group" aria-label="Example profiles">
          {PROFILES.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Show example ${i + 1}`}
              aria-current={i === index ? "true" : undefined}
              className="group inline-flex h-9 w-7 items-center justify-center rounded-full"
            >
              <span
                aria-hidden
                className={`block h-1.5 rounded-full transition-all duration-300 ${
                  i === index ? "w-4 bg-ink" : "w-1.5 bg-ink-3/60 group-hover:bg-ink-3"
                }`}
              />
            </button>
          ))}
        </div>
        {!reduce && (
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            aria-label="Pause example animation"
            title={paused ? "Resume" : "Pause"}
            className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 hover:text-ink"
          >
            <svg aria-hidden viewBox="0 0 16 16" width={14} height={14}>
              {paused ? (
                <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
              ) : (
                <path d="M5 3.5v9M11 3.5v9" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
              )}
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
