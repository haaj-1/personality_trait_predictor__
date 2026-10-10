"use client";

import { useEffect, useRef, useState } from "react";
import { TRAITS } from "@/data/content";

/** Plain numbers only (the full model is never sent to the client for this chart). */
export type AccuracyData = {
  /** R² per trait (5 arrays) for k = 1..50. */
  perTrait: number[][];
  /** Mean R² across traits for k = 1..50. */
  avg: number[];
  baseline: { k: number; r2: number }[];
  nonlinear: { name: string; k: number; r2: number }[];
};

/** Width used for the server render and until the container has been measured. */
const DEFAULT_W = 720;
/** Below this width: fewer ticks, no per-trait lines (phones). */
const NARROW = 520;
const FONT = 12;

/**
 * R² of the short form against the full 50-item score, by number of questions.
 * Drawn at the container's real pixel width (ResizeObserver), so labels stay at
 * 12 CSS px on every screen instead of shrinking with a scaled viewBox.
 */
export function AccuracyChart({ data }: { data: AccuracyData }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(DEFAULT_W);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = W < NARROW;
  const H = Math.round(Math.min(340, Math.max(240, W * 0.5)));
  const M = narrow ? { l: 40, r: 10, t: 14, b: 44 } : { l: 48, r: 20, t: 20, b: 44 };
  const x = (k: number) => M.l + ((k - 1) / 49) * (W - M.l - M.r);
  const y = (r2: number) => M.t + (1 - Math.max(0, Math.min(1, r2))) * (H - M.t - M.b);
  const yTicks = narrow ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  const xTicks = narrow ? [1, 10, 20, 30, 50] : [1, 10, 20, 30, 40, 50];

  const { perTrait, avg, baseline, nonlinear } = data;
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const nlName = nonlinear[0]?.name;
  const label = { fill: "var(--ink-3)", fontFamily: "var(--font-mono)" };

  return (
    <figure>
      <div ref={box} className="w-full">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          className="block h-auto w-full"
          role="img"
          aria-labelledby="acc-title acc-desc"
        >
          <title id="acc-title">Accuracy of the short form by number of questions</title>
          <desc id="acc-desc">
            Mean R² against the full 50-item score rises from {avg[0].toFixed(2)} after one question to{" "}
            {avg[19].toFixed(2)} after 20 and {avg[29].toFixed(2)} after 30.
          </desc>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} style={{ stroke: "var(--rule)" }} />
              <text x={M.l - 8} y={y(v) + 4} textAnchor="end" fontSize={FONT} style={label}>
                {narrow ? String(v) : v.toFixed(2)}
              </text>
            </g>
          ))}
          {xTicks.map((k) => (
            <text key={k} x={x(k)} y={H - M.b + 20} textAnchor="middle" fontSize={FONT} style={label}>
              {k}
            </text>
          ))}
          <text x={W - M.r} y={H - 6} textAnchor="end" fontSize={FONT} style={label}>
            questions answered →
          </text>
          {[20, 30].map((k) => (
            <line key={k} x1={x(k)} x2={x(k)} y1={M.t} y2={H - M.b} strokeDasharray="2 4" style={{ stroke: "var(--rule-strong)" }} />
          ))}

          {!narrow &&
            perTrait.map((vals, t) => (
              <path
                key={t}
                className={`trait-${TRAITS[t].key}`}
                d={path(vals)}
                fill="none"
                strokeWidth={1.5}
                style={{ stroke: "var(--t)", opacity: 0.75 }}
              />
            ))}
          <path d={path(avg)} fill="none" strokeWidth={3} strokeLinejoin="round" style={{ stroke: "var(--ink)" }} />

          {baseline.map((b) => (
            <circle
              key={`b${b.k}`}
              cx={x(b.k)}
              cy={y(b.r2)}
              r={narrow ? 4 : 5}
              strokeWidth={1.75}
              style={{ fill: "var(--paper)", stroke: "var(--ink-3)" }}
            />
          ))}
          {!narrow &&
            nonlinear.map((n) => (
              <rect
                key={`n${n.name}${n.k}`}
                x={x(n.k) - 4.5}
                y={y(n.r2) - 4.5}
                width={9}
                height={9}
                transform={`rotate(45 ${x(n.k)} ${y(n.r2)})`}
                style={{ fill: "var(--ink)" }}
              />
            ))}
        </svg>
      </div>
      <figcaption className={`mt-4 flex gap-2 text-xs text-ink-3 ${narrow ? "flex-col" : "flex-row flex-wrap gap-x-6"}`}>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-[3px] w-6 shrink-0 rounded-full bg-ink" /> Linear short form, mean of five traits
        </span>
        <span className={`${narrow ? "hidden" : "inline-flex"} items-center gap-2`}>
          <span className="inline-block h-[2px] w-6 shrink-0 rounded-full bg-[linear-gradient(90deg,var(--ext),var(--est),var(--agr),var(--csn),var(--opn))]" />{" "}
          Each trait
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border-[1.75px] border-ink-3" /> Naive prorated scoring
        </span>
        {nlName ? (
          <span className={`${narrow ? "hidden" : "inline-flex"} items-center gap-2`}>
            <span className="inline-block h-2 w-2 shrink-0 rotate-45 bg-ink" /> {nlName}
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}
