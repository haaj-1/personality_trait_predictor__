"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Radar } from "@/components/Radar";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { ANSWER_OPTIONS, MIN_ANSWERS, TRAITS, type TraitContent } from "@/data/content";
import { model } from "@/lib/bundled";
import { resultsToCSV, resultsToJSON } from "@/lib/export";
import { fmtInt, fmtPct, signed } from "@/lib/format";
import { useHash, useIsClient } from "@/lib/hash-store";
import {
  answeredPrefixLength,
  checkResponses,
  displayPercentile,
  distinctiveAgreementAt,
  levelOf,
  ordinal,
  predict,
  strengthOf,
  type Answers,
  type Prediction,
  type ResponseCheck,
  type TraitPrediction,
} from "@/lib/model";
import { answersFromHash, answersToHash, encodeAnswers } from "@/lib/share";

type View =
  | { kind: "none" }
  | { kind: "broken" }
  | { kind: "short"; k: number; answers: Answers }
  | { kind: "ok"; answers: Answers; prediction: Prediction; check: ResponseCheck };

/** Tell apart: no answers in the link, a damaged link, too few answers, and a real result. */
export function parseResultsHash(hash: string): View {
  const hasPayload = new URLSearchParams(hash.replace(/^#/, "")).has("a");
  if (!hasPayload) return { kind: "none" };
  const answers = answersFromHash(hash);
  if (!answers) return { kind: "broken" };
  const k = answeredPrefixLength(model, answers);
  if (k === 0) return { kind: "broken" };
  if (k < MIN_ANSWERS) return { kind: "short", k, answers };
  return { kind: "ok", answers, prediction: predict(model, answers, k), check: checkResponses(model, answers, k) };
}

export function ResultsView() {
  const isClient = useIsClient();
  const hash = useHash();
  const view = useMemo(() => parseResultsHash(hash), [hash]);

  if (!isClient) return <div className="min-h-dvh" aria-busy="true" />;
  switch (view.kind) {
    case "none":
      return (
        <Message kicker="Results" title={<>Nothing here <em className="text-ink-2">yet.</em></>}>
          Results live in the link itself, so this page is empty until you take the test or open a shared link.
        </Message>
      );
    case "broken":
      return (
        <Message kicker="Link problem" title={<>This link looks <em className="text-ink-2">incomplete.</em></>}>
          Part of the address may have been cut off when it was copied. Ask for the link again, or take the test
          yourself.
        </Message>
      );
    case "short":
      return (
        <Message
          kicker="Unfinished test"
          title={<>Not enough answers <em className="text-ink-2">yet.</em></>}
          cta={{ href: `/test#length=quick&a=${encodeAnswers(view.answers)}`, label: "Continue the test" }}
          progress={view.k}
        >
          <ShortCopy k={view.k} total={Object.keys(view.answers).length} />
        </Message>
      );
    case "ok":
      return <Results answers={view.answers} prediction={view.prediction} check={view.check} />;
  }
}

/**
 * Copy for a link that does not reach a result. Answers are read along the test's
 * question order, so answers off that order's first statements do not count yet;
 * say how many the link holds, not only how many count.
 */
function ShortCopy({ k, total }: { k: number; total: number }) {
  if (total <= k) {
    return (
      <>
        You answered {k} of the {MIN_ANSWERS} needed for a result. Below that, the estimates are too rough to be worth
        showing. Your answers are kept when you continue.
      </>
    );
  }
  return (
    <>
      Your link has {total} answers, but a result needs the first {MIN_ANSWERS} statements the test asks, in its order,
      and only {k} of those {k === 1 ? "is" : "are"} answered. Continue the test to fill the gaps; all {total} answers are
      kept.
    </>
  );
}

function Message({
  kicker,
  title,
  children,
  cta = { href: "/test", label: "Take the test" },
  progress,
}: {
  kicker: string;
  title: React.ReactNode;
  children: React.ReactNode;
  cta?: { href: string; label: string };
  /** For an unfinished test: how many of the first MIN_ANSWERS statements are answered. */
  progress?: number;
}) {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        className="mx-auto grid w-full max-w-[1240px] flex-1 items-center gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
      >
        <div className="flex flex-col items-start">
          <p className="kicker" data-testid="results-state">
            {kicker}
          </p>
          <h1 className="font-display mt-5 text-[clamp(2.6rem,6vw,5rem)] leading-[0.98]">{title}</h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-2">{children}</p>
          {progress !== undefined && (
            <div className="mt-8 w-full max-w-sm" data-testid="short-progress">
              <div className="flex gap-[3px]" aria-hidden>
                {Array.from({ length: MIN_ANSWERS }, (_, i) => (
                  <span key={i} className={`h-[5px] flex-1 rounded-full ${i < progress ? "bg-ink" : "bg-rule-strong"}`} />
                ))}
              </div>
              <p className="mt-2 font-mono text-xs text-ink-3 tabular">
                {progress} / {MIN_ANSWERS} answered in order
              </p>
            </div>
          )}
          <Link href={cta.href} className="mt-10 inline-flex min-h-14 items-center gap-3 rounded-full bg-ink px-8 text-paper">
            {cta.label} <span aria-hidden>→</span>
          </Link>
        </div>
        {/* An empty chart: where a result will appear (outline only, no values). */}
        <figure className="hidden w-full max-w-[520px] justify-self-center lg:block" aria-hidden>
          <Radar className="w-full" title="Empty pentagon chart" data={TRAITS.map((t) => ({ key: t.key, name: t.name }))} />
        </figure>
      </main>
    </>
  );
}

/**
 * The hero's own line: the most distinctive pole, then the next most
 * distinctive trait (the rows below describe each trait in full).
 */
function heroSynthesis(traits: readonly TraitPrediction[], top: number): string {
  const rest = traits
    .map((t, i) => ({ t, i }))
    .filter((x) => x.i !== top)
    .sort((a, b) => Math.abs(b.t.percentile - 50) - Math.abs(a.t.percentile - 50));
  const next = rest[0];
  if (Math.abs(next.t.percentile - 50) < 15) {
    const ps = rest.map((x) => displayPercentile(x.t.percentile));
    return `Otherwise close to the middle: your other four traits sit between the ${ordinal(Math.min(...ps))} and ${ordinal(
      Math.max(...ps),
    )} percentiles.`;
  }
  const pole = next.t.percentile >= 50 ? TRAITS[next.i].high : TRAITS[next.i].low;
  return `Next most distinctive: more ${pole.label.toLowerCase()} than most, at the ${ordinal(
    displayPercentile(next.t.percentile),
  )} percentile for ${next.t.name}.`;
}

/** "At 20 statements" when k was benchmarked, else the benchmark bucket k falls in ("With 10–14 statements"). */
function agreementSpan(k: number, bucket: number): string {
  if (k === bucket) return `At ${k} statements`;
  const next = [...model.evaluation.ks].sort((a, b) => a - b).find((x) => x > bucket);
  return `With ${bucket}–${(next ?? model.order.length) - 1} statements`;
}

/** Below this many answers the hero states the likely range, not just the point estimate. */
const SOFT_K = 20;

const CAUTION_COPY: Record<NonNullable<ResponseCheck["reason"]>, string> = {
  identical: "You gave the same answer to every statement, so these results probably don't describe you well.",
  flat: "You gave almost the same answer to every statement, so these results probably don't describe you well.",
  "agree-all":
    "You agreed with far more statements than almost anyone in the reference sample. Agreeing regardless of content pushes some scores up (Neuroticism most of all), so read these results with care.",
  "disagree-all":
    "You disagreed with far more statements than almost anyone in the reference sample. Disagreeing regardless of content pushes some scores down, so read these results with care.",
};

function Results({ answers, prediction, check }: { answers: Answers; prediction: Prediction; check: ResponseCheck }) {
  const { k, traits } = prediction;
  const exact = k >= model.order.length;
  const invalid = check.status === "invalid";
  const top = traits[prediction.mostDistinctive];
  const topContent = TRAITS[prediction.mostDistinctive];
  const balanced = Math.abs(top.percentile - 50) < 10;
  const high = top.percentile >= 50;
  const pole = high ? topContent.high : topContent.low;
  const p = displayPercentile(top.percentile);
  const soft = k < SOFT_K;
  const [bandLo, bandHi] = top.percentileBand.map(displayPercentile);
  const avgRmse = traits.reduce((s, t) => s + t.rmse, 0) / traits.length;
  const agreement = distinctiveAgreementAt(model, k);
  const [dismissed, setDismissed] = useState(false);

  return (
    <>
      <SiteHeader cta={false} />
      <main id="main" className="flex-1">
        {check.status === "caution" && !dismissed && check.reason && (
          <div className="mx-auto max-w-[1240px] px-5 pt-4 sm:px-8">
            <div
              role="note"
              data-testid="validity-notice"
              className="flex items-start gap-4 rounded-2xl border border-rule-strong bg-card px-5 py-4 text-[0.95rem] leading-relaxed text-ink-2"
            >
              <span aria-hidden className="mt-0.5 font-mono text-ink">!</span>
              <p className="flex-1">{CAUTION_COPY[check.reason]}</p>
              <button
                type="button"
                onClick={() => setDismissed(true)}
                className="-my-2 -mr-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-ink-3 hover:text-ink"
                aria-label="Dismiss this notice"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------ hero */}
        <section className={`trait-${top.key} relative overflow-hidden`}>
          <div
            className="aura"
            aria-hidden
            style={{
              background: invalid
                ? "none"
                : "radial-gradient(45% 55% at 20% 30%, color-mix(in oklab, var(--t) 34%, transparent), transparent 70%), radial-gradient(35% 40% at 85% 60%, color-mix(in oklab, var(--t) 18%, transparent), transparent 70%)",
            }}
          />
          <div className="relative mx-auto grid max-w-[1240px] items-center gap-8 px-5 pb-14 pt-6 sm:px-8 md:pt-12 lg:grid-cols-[1.15fr_1fr] lg:gap-4">
            <div>
              <p className="kicker" data-testid="result-meta">
                <span className="kicker-seg">Your results</span>{" "}
                <span className="kicker-seg">
                  · {k} of {model.order.length} statements
                </span>{" "}
                <span className="kicker-seg">· {avgRmse === 0 ? "exact scoring" : `typical error ±${avgRmse.toFixed(2)}`}</span>
              </p>
              {invalid ? (
                <div data-testid="validity-invalid">
                  <h1 className="font-display mt-6 text-[clamp(2.8rem,7vw,6rem)] leading-[0.94] tracking-[-0.02em]">
                    {check.reason === "identical" ? (
                      <>
                        The same answer, <em>every time.</em>
                      </>
                    ) : (
                      <>
                        Almost the same answer, <em>every time.</em>
                      </>
                    )}
                  </h1>
                  <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-2">
                    {check.reason && CAUTION_COPY[check.reason]} The model learned from people whose answers varied, so
                    it has no basis for reading a profile from this pattern. The numbers below are shown for
                    completeness only.
                  </p>
                  <Link
                    href="/test"
                    className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 text-paper"
                  >
                    Take the test again <span aria-hidden>→</span>
                  </Link>
                </div>
              ) : balanced ? (
                <>
                  <h1 className="font-display mt-6 text-[clamp(3rem,7.6vw,6.6rem)] leading-[0.92] tracking-[-0.02em]">
                    Remarkably <em>balanced.</em>
                  </h1>
                  <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-2">
                    None of your five traits sits far from the middle. The one furthest out is{" "}
                    <span className="text-trait">{top.name}</span>, at the {ordinal(p)} percentile. Being near the middle is
                    common, and it usually means you adapt to the situation rather than defaulting to one end.
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-6 text-ink-2">
                    Most distinctive trait: <span className="text-trait font-medium">{top.name}</span>
                  </p>
                  <h1
                    className="font-display mt-3 text-[clamp(3.2rem,8.4vw,7.2rem)] leading-[0.98] tracking-[-0.025em]"
                    data-testid="hero-title"
                  >
                    {check.status === "caution" ? "Leaning" : strengthOf(top.percentile, top.percentileBand)}{" "}
                    <em className="text-trait">{pole.label.toLowerCase()}.</em>
                  </h1>
                  <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-2" data-testid="hero-synthesis">
                    {heroSynthesis(traits, prediction.mostDistinctive)}
                  </p>
                </>
              )}
              {!invalid && (
                <div className="mt-8 border-t border-rule pt-6">
                  <div className="flex items-end gap-5">
                    <p className="num text-trait text-[4.2rem] leading-[0.8] tabular" data-testid="hero-percentile">
                      {ordinal(p)}
                    </p>
                    <p className="max-w-[17rem] pb-1 text-sm leading-snug text-ink-2" data-testid="hero-percentile-text">
                      {soft ? (
                        <>
                          percentile in {top.name}, likely somewhere between the {ordinal(bandLo)} and {ordinal(bandHi)}:{" "}
                          {Math.abs(p - 50) < 20 ? "near the middle of" : high ? "probably higher than most of" : "probably lower than most of"}
                        </>
                      ) : (
                        <>
                          percentile in {top.name}: {high ? `higher than about ${p}%` : `lower than about ${100 - p}%`} of
                        </>
                      )}
                      {model.dataset.nTrain > 0 ? ` ${fmtInt(model.dataset.nTrain)}` : ""} people in the reference sample.
                    </p>
                  </div>
                  {agreement && !exact && (
                    <p className="mt-4 max-w-md text-xs leading-relaxed text-ink-3" data-testid="pick-agreement">
                      {agreementSpan(k, agreement.k)}, the most distinctive trait matches the full 50-statement test for
                      about {fmtPct(agreement.agreement)} of people. Answer more to firm it up.
                    </p>
                  )}
                </div>
              )}
            </div>
            <figure className="mx-auto w-full max-w-[540px]">
              <Radar
                className="w-full"
                muted={invalid}
                title={`Pentagon chart of your percentiles: ${traits.map((t) => `${t.name} ${displayPercentile(t.percentile)}`).join(", ")}`}
                data={traits.map((t) => ({ key: t.key, name: t.name, value: t.percentile, band: t.percentileBand }))}
              />
              <figcaption className="kicker mt-1 text-center text-[0.7rem]">
                <span className="kicker-seg">Percentiles</span>{" "}
                {!exact && <span className="kicker-seg">· shaded ring = likely range</span>}{" "}
                <span className="kicker-seg">· dashed ring = median</span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* -------------------------------------------------------- spectra */}
        {invalid ? (
          // Not a meaningful profile: the numbers stay available, without trait copy, behind a toggle.
          <section className="mx-auto max-w-[1240px] px-5 pt-10 sm:px-8 md:pt-16" aria-label="Your five dimensions">
            <h2 className="sr-only">Your five dimensions</h2>
            <details className="group rounded-[22px] border border-rule" data-testid="invalid-numbers">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 sm:px-7 [&::-webkit-details-marker]:hidden">
                <span>
                  <span className="font-medium">Show the numbers anyway</span>{" "}
                  <span className="text-sm text-ink-3">five percentiles, without descriptions</span>
                </span>
                <span aria-hidden className="text-ink-3 transition-transform duration-300 group-open:rotate-180">
                  ↓
                </span>
              </summary>
              <div className="border-t border-rule px-5 sm:px-7">
                {traits.map((t, i) => (
                  <SpectrumRow key={t.key} t={t} index={i} muted />
                ))}
              </div>
            </details>
          </section>
        ) : (
          <section className="mx-auto max-w-[1240px] px-5 pt-10 sm:px-8 md:pt-16" aria-labelledby="dims">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 id="dims" className="font-display text-[clamp(2.3rem,5vw,4rem)] leading-none tracking-[-0.02em]">
                Your five <em>dimensions.</em>
              </h2>
              <p className="max-w-sm text-sm leading-relaxed text-ink-3">
                {exact
                  ? "Each bar is its own scale. Scored exactly from all 50 statements. The marker is your percentile."
                  : "Each bar is its own scale. The marker is your percentile; the shaded band is the likely range. On held-out data, about two in three people with an estimate like yours land inside it on the full test."}
              </p>
            </div>
            <div className="mt-10 border-b border-rule">
              {traits.map((t, i) => (
                <SpectrumRow key={t.key} t={t} index={i} />
              ))}
            </div>
          </section>
        )}

        {/* -------------------------------------------------------- actions */}
        {!invalid && <Actions answers={answers} prediction={prediction} />}

        {/* --------------------------------------------------------- caveat */}
        <section className="mx-auto max-w-[1240px] px-5 pt-16 sm:px-8">
          <div className="grid gap-6 rounded-[22px] border border-rule p-6 text-sm leading-relaxed text-ink-2 sm:p-8 md:grid-cols-3">
            <p>
              <strong className="font-medium text-ink">Tendencies, not types.</strong> The Big Five describe how people
              typically differ. They shift a little with age, mood and context, and none of them is good or bad.
            </p>
            <p>
              <strong className="font-medium text-ink">Compared with whom?</strong> Percentiles are relative to people who
              took the same 50 statements online in 2016–18, from many countries.
            </p>
            <p>
              <strong className="font-medium text-ink">Not a diagnosis.</strong> This is for curiosity and reflection. It
              cannot tell you about mental health, and it should not be used for hiring.{" "}
              <Link href="/method" className="link inline-block py-1 text-ink">
                How it works
              </Link>
            </p>
          </div>
        </section>
      </main>
      <SiteFooter version={model.version} />
    </>
  );
}

function SpectrumRow({ t, index, muted = false }: { t: TraitPrediction; index: number; muted?: boolean }) {
  const content: TraitContent = TRAITS[index];
  const [showAll, setShowAll] = useState(false);
  const level = levelOf(t.percentile);
  const text = level === "high" ? content.high.description : level === "low" ? content.low.description : content.middle;
  const notice = level === "high" ? content.high.notice : level === "low" ? content.low.notice : null;
  const p = displayPercentile(t.percentile);
  const contributions = t.contributions.slice(0, showAll ? 8 : 3);

  return (
    <article
      className={`trait-${t.key} grid gap-x-12 gap-y-6 border-t border-rule md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)] ${
        muted ? "py-8 first:border-t-0 md:py-10" : "py-10 md:py-14"
      }`}
      data-testid={`trait-${t.key}`}
    >
      <div>
        <h3 className={`font-display mt-2 text-[2.6rem] leading-none sm:text-[3.1rem] ${muted ? "text-ink-2" : "text-trait"}`}>
          {t.name}
        </h3>
        <p className="mt-4 max-w-sm text-[0.95rem] leading-relaxed text-ink-2">{content.definition}</p>
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p className="num text-[2.6rem] leading-none tabular">
            {ordinal(p)} <span className="font-sans text-sm text-ink-3">percentile</span>
          </p>
          <p className="font-mono text-xs text-ink-3 tabular">
            score {t.score.toFixed(2)} / 5{t.rmse > 0 ? ` · ±${t.rmse.toFixed(2)}` : " · exact"}
          </p>
        </div>

        <Spectrum
          value={t.percentile}
          band={t.percentileBand}
          low={content.low.label}
          high={content.high.label}
          name={t.name}
          muted={muted}
        />

        {!muted && <p className="mt-6 max-w-2xl leading-relaxed text-ink-2">{text}</p>}
        {!muted && notice && (
          <ul className="mt-4 space-y-1.5 text-[0.95rem] text-ink-2">
            {notice.map((n) => (
              <li key={n} className="flex gap-3">
                <span aria-hidden className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-trait" />
                <span>
                  <span className="sr-only">You might notice: </span>
                  {n}
                </span>
              </li>
            ))}
          </ul>
        )}

        {!muted && t.contributions.length > 0 && (
          <details className="group mt-7 rounded-2xl border border-rule bg-card/60 open:bg-card">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
              <span className="font-medium">What drove this</span>
              <span className="flex items-center gap-3 text-xs text-ink-3">
                <span className="hidden sm:inline">
                  <span className="sr-only">, </span>
                  Top {Math.min(3, t.contributions.length)} of {t.contributions.length}
                </span>
                <span aria-hidden className="transition-transform duration-300 group-open:rotate-180">
                  ↓
                </span>
              </span>
            </summary>
            <div className="border-t border-rule px-5 pb-5 pt-4">
              <p className="text-xs leading-relaxed text-ink-3">
                Each answer&apos;s effect on your {t.name} score compared with an average answer, in points on the 1–5
                scale. Toward <em>{content.high.label.toLowerCase()}</em> is +, toward{" "}
                <em>{content.low.label.toLowerCase()}</em> is −.
              </p>
              <ol className="mt-4 space-y-4">
                {contributions.map((c) => (
                  <Contribution key={c.itemIndex} c={c} max={Math.abs(t.contributions[0].value)} panelTrait={index} />
                ))}
              </ol>
              {t.contributions.length > 3 && (
                <button
                  type="button"
                  className="mt-4 min-h-11 text-sm text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-ink"
                  onClick={() => setShowAll((v) => !v)}
                >
                  {showAll ? "Show fewer" : `Show ${Math.min(8, t.contributions.length) - 3} more`}
                </button>
              )}
            </div>
          </details>
        )}
      </div>
    </article>
  );
}

function Spectrum({
  value,
  band,
  low,
  high,
  name,
  muted = false,
}: {
  value: number;
  band: [number, number];
  low: string;
  high: string;
  name: string;
  muted?: boolean;
}) {
  const v = Math.min(98.5, Math.max(1.5, value));
  return (
    <div className="mt-6" role="img" aria-label={`${name}: ${ordinal(displayPercentile(value))} percentile, likely between ${ordinal(displayPercentile(band[0]))} and ${ordinal(displayPercentile(band[1]))}, on a scale from ${low} to ${high}`}>
      {/* muted (results shown for completeness): grey out the marks, never the text */}
      <div className={`relative h-8 ${muted ? "opacity-60 grayscale" : ""}`}>
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-track" data-testid="track" />
        {[25, 50, 75].map((x) => (
          <div
            key={x}
            className={`absolute top-1/2 w-px -translate-y-1/2 bg-ink-3 ${x === 50 ? "h-6" : "h-3"}`}
            style={{ left: `${x}%` }}
          />
        ))}
        <div
          className="spectrum-band absolute top-1/2 h-4 -translate-y-1/2 rounded-full"
          style={{
            left: `${band[0]}%`,
            width: `${Math.max(1, band[1] - band[0])}%`,
            background: "color-mix(in oklab, var(--t) 32%, transparent)",
          }}
        />
        <div
          className="spectrum-marker absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-paper bg-trait shadow-[0_2px_10px_-2px_rgb(0_0_0/0.35)]"
          style={{ left: `${v}%` }}
          data-testid="marker"
          data-percentile={value.toFixed(3)}
        />
      </div>
      <div className={`mt-2 flex justify-between font-mono text-[0.72rem] uppercase tracking-[0.12em] ${muted ? "text-ink-2" : "text-ink-3"}`}>
        <span>← {low}</span>
        <span className="hidden sm:inline">median</span>
        <span>{high} →</span>
      </div>
    </div>
  );
}

function Contribution({
  c,
  max,
  panelTrait,
}: {
  c: TraitPrediction["contributions"][number];
  max: number;
  /** The trait whose panel this row is in: the item's own trait is named only when it differs. */
  panelTrait: number;
}) {
  const itemTraitIndex = model.items[c.itemIndex].trait;
  const itemTrait = TRAITS[itemTraitIndex];
  const width = max > 0 ? (Math.abs(c.value) / max) * 50 : 0;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2">
      <p className="leading-snug">&ldquo;{c.text}&rdquo;</p>
      <span className="text-trait font-mono text-sm tabular">{signed(c.value)}</span>
      <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-xs text-ink-3">
          You said <span className="text-ink-2">{ANSWER_OPTIONS[c.answer - 1].label.toLowerCase()}</span>
          {itemTraitIndex !== panelTrait && (
            <span className={`trait-${itemTrait.key} ml-2 whitespace-nowrap`}>
              <span className="sr-only">, </span>
              <span aria-hidden className="mr-1.5 inline-block h-1.5 w-1.5 -translate-y-px rounded-full bg-trait align-middle" />
              from {itemTrait.name}
            </span>
          )}
        </span>
        <span className="relative ml-auto hidden h-1.5 w-32 rounded-full bg-paper-3 sm:block" aria-hidden>
          <span className="absolute inset-y-[-3px] left-1/2 w-px bg-ink-3" />
          {/* same trait colour both ways: solid toward the high pole, outlined toward the low pole */}
          <span
            className="absolute inset-y-0 rounded-full"
            style={{
              left: c.value >= 0 ? "50%" : `${50 - width}%`,
              width: `${width}%`,
              background: c.value >= 0 ? "var(--t)" : "color-mix(in oklab, var(--t) 30%, transparent)",
              boxShadow: c.value >= 0 ? undefined : "inset 0 0 0 1px var(--t)",
            }}
          />
        </span>
      </div>
    </li>
  );
}

function download(name: string, mime: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Actions({ answers, prediction }: { answers: Answers; prediction: Prediction }) {
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  const resetTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (resetTimer.current) window.clearTimeout(resetTimer.current);
    },
    [],
  );
  const shareUrl = typeof window === "undefined" ? "" : `${window.location.origin}/results${answersToHash(answers)}`;
  const remaining = model.order.length - prediction.k;
  const stamp = new Date().toISOString().slice(0, 10);

  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    // A second click restarts the timer instead of leaving the first one to reset the label early.
    if (resetTimer.current) window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => {
      resetTimer.current = null;
      setCopied("idle");
    }, 2400);
  }

  const btn =
    "inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-rule-strong px-4 text-[0.95rem] text-ink transition-colors hover:bg-paper-2";

  return (
    <section className="mx-auto max-w-[1240px] px-5 pt-16 sm:px-8" aria-labelledby="keep">
      <div className="grid gap-10 rounded-[28px] bg-paper-2 p-6 sm:p-10 lg:grid-cols-[1fr_1.2fr] lg:items-center">
        <div>
          <h2 id="keep" className="font-display text-[clamp(2.1rem,4vw,3.2rem)] leading-none">
            Keep it, <em>share it.</em>
          </h2>
          <p className="mt-4 max-w-md leading-relaxed text-ink-2">
            Your answers live only in this page&apos;s link. Copy it to come back later or to show someone; nothing is
            saved anywhere else.
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={copy}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-6 text-[0.95rem] font-medium text-paper"
            data-testid="copy-link"
          >
            {copied === "ok" ? (
              <>
                Link copied <span aria-hidden>✓</span>
              </>
            ) : copied === "fail" ? (
              "Copy failed, use the box below"
            ) : (
              "Copy share link"
            )}
          </button>
          <span role="status" aria-live="polite" className="sr-only" data-testid="copy-status">
            {copied === "ok"
              ? "Share link copied to the clipboard."
              : copied === "fail"
                ? "Copying failed. The link is in the box below."
                : ""}
          </span>
          <label className="sr-only" htmlFor="share-url">
            Share link
          </label>
          <input
            id="share-url"
            readOnly
            value={shareUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="min-h-11 w-full min-w-0 rounded-xl border border-rule bg-card px-4 font-mono text-xs text-ink-2"
            data-testid="share-url"
          />
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              className={btn}
              onClick={() => download(`fivefold-${stamp}.json`, "application/json", resultsToJSON(model, prediction, answers))}
            >
              <DownloadIcon /> Save .json
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => download(`fivefold-${stamp}.csv`, "text/csv", resultsToCSV(model, prediction, answers))}
            >
              <DownloadIcon /> Save .csv
            </button>
          </div>
          {remaining > 0 && (
            <Link
              href={`/test#length=full&a=${encodeAnswers(answers)}`}
              className="group mt-1 inline-flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-dashed border-rule-strong px-5 py-3 text-left hover:bg-paper-3/60"
            >
              <span>
                <span className="font-medium">Sharpen this result.</span>{" "}
                <span className="text-ink-2">
                  Answer the remaining {remaining} for exact scoring; your {prediction.k} answers are kept.
                </span>
              </span>
              <span aria-hidden className="transition-transform group-hover:translate-x-1">
                →
              </span>
            </Link>
          )}
          <Link
            href="/test"
            className="mt-1 inline-flex min-h-11 items-center self-start text-sm text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-ink"
          >
            Start over with a new test
          </Link>
        </div>
      </div>
    </section>
  );
}

function DownloadIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" width={15} height={15} className="shrink-0">
      <path d="M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
