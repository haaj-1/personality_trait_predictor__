"use client";

import Link from "next/link";
import type { LengthId } from "@/data/content";

export type LengthOption = {
  id: LengthId;
  k: number;
  name: string;
  minutes: number;
  rmse: number;
  r2: number;
};

const BLURB: Record<LengthId, string> = {
  quick: "The short form. Close to the full test, in a fraction of the time.",
  standard: "Tighter error bars, still well under ten minutes.",
  full: "All fifty items, scored exactly. No model, no error band.",
};

export function LengthPicker({
  options,
  onPick,
  headingLevel = "h3",
}: {
  options: LengthOption[];
  /** If given, cards are buttons; otherwise links to /test#length=… */
  onPick?: (id: LengthId) => void;
  headingLevel?: "h2" | "h3";
}) {
  const H = headingLevel;
  return (
    <ul className="grid gap-4 md:grid-cols-3" role="list">
      {options.map((o) => {
        const exact = o.rmse === 0;
        const explained = exact ? 100 : Math.round(o.r2 * 100);
        const body = (
          <>
            <H className="font-display text-[2.4rem] leading-none">{o.name}</H>
            <p className="mt-2 font-mono text-[0.8rem] text-ink-2 tabular">
              {o.k} questions · ~{o.minutes} min
            </p>
            <p className="mt-5 text-[0.95rem] leading-relaxed text-ink-2">{BLURB[o.id]}</p>
            {/* mt-auto: metrics and CTA share a baseline across cards whatever the blurb length */}
            <div className="mt-auto pt-6">
              <div className="border-t border-rule pt-4">
                {/* The bar shows how much of the full test this length explains (R²); error is secondary. */}
                <p className="text-sm text-ink-2">
                  {exact ? "The full test, scored exactly" : `Explains ${explained}% of the full test`}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-3" aria-hidden>
                  <div className="h-full rounded-full bg-ink" style={{ width: `${explained}%` }} />
                </div>
                <p className="mt-2 font-mono text-xs text-ink-3 tabular">
                  {exact ? "No model, no error band" : `Typical error ±${o.rmse.toFixed(2)} pts`}
                </p>
              </div>
              <span className="mt-6 inline-flex items-center gap-2 font-medium text-ink">
                Start {o.name.toLowerCase()}
                <span aria-hidden className="transition-transform duration-300 group-hover:translate-x-1">
                  →
                </span>
              </span>
            </div>
          </>
        );
        const cls =
          "group flex h-full w-full flex-col rounded-[22px] border border-rule bg-card p-6 text-left transition-all duration-300 hover:-translate-y-1 hover:border-rule-strong hover:shadow-[0_18px_40px_-24px_rgb(0_0_0/0.35)] sm:p-7";
        return (
          <li key={o.id} className="flex">
            {onPick ? (
              <button type="button" className={cls} onClick={() => onPick(o.id)} data-length={o.id}>
                {body}
              </button>
            ) : (
              <Link href={`/test#length=${o.id}`} className={cls} data-length={o.id}>
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
