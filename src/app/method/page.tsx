import type { Metadata } from "next";
import Link from "next/link";
import { AccuracyChart, type AccuracyData } from "@/components/AccuracyChart";
import { DominantShare } from "@/components/DominantShare";
import { MethodToc, MethodTocMobile } from "@/components/MethodToc";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { CITATIONS, TRAITS } from "@/data/content";
import { isStubModel, model } from "@/lib/bundled";
import { pageOpenGraph, pageTwitter } from "@/lib/site";
import { fmtCoef, fmtInt, fmtPct } from "@/lib/format";
import { distinctiveAgreementAt, meanR2, meanRmse, ordinal } from "@/lib/model";

const SHARE_DESCRIPTION =
  "How the test is scored, how the short form was trained and evaluated, and the limits of what it can tell you.";

export const metadata: Metadata = {
  title: "Method & model card",
  description:
    "How the test is scored, how the short form was trained and evaluated, what was wrong with the old version, and the limits of what it can tell you.",
  alternates: { canonical: "/method" },
  openGraph: pageOpenGraph("/method", "Method & model card", SHARE_DESCRIPTION),
  twitter: pageTwitter("Method & model card", SHARE_DESCRIPTION),
};

const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;

/** Two numbers as R²: 2 decimals, or 3 when they would otherwise look identical. */
function r2Pair(a: number, b: number): [string, string] {
  const d = fmtCoef(a) === fmtCoef(b) ? 3 : 2;
  return [a.toFixed(d), b.toFixed(d)];
}

/** Cleaning steps in plain language, with the filter as written in the code as a mono suffix. */
function cleaningLabel(step: string): { text: string; code?: string } {
  if (step === "raw") return { text: "Responses in the download" };
  if (step.startsWith("IPC")) return { text: "One submission per network", code: "IPC = 1" };
  if (step.startsWith("no missing")) return { text: "No statement left blank" };
  if (step.startsWith("valid range")) return { text: "Every answer between 1 and 5" };
  if (step.startsWith("not a straight-liner")) return { text: "Not the same answer to all 50" };
  if (step.startsWith("testelapse")) return { text: "Took 50 s to 60 min", code: "testelapse" };
  return { text: step };
}

/** The correlation between two traits as "−0.23". */
function corr(c: number[][] | undefined, a: number, b: number): string | null {
  const v = c?.[a]?.[b];
  return v === undefined ? null : v.toFixed(2).replace("-", "−");
}

const SECTIONS = [
  ["summary", "In short"],
  ["bug", "What was wrong before"],
  ["data", "Data"],
  ["scoring", "Scoring"],
  ["short-form", "The short form"],
  ["accuracy", "Accuracy"],
  ["bias", "Bias check"],
  ["limits", "Limitations"],
  ["credits", "Credits & privacy"],
] as const;

export default function MethodPage() {
  const ev = model.evaluation;
  const ds = model.dataset;
  const k25 = ev.linear.find((r) => r.k === 25) ?? ev.linear[Math.floor(ev.linear.length / 2)];
  const nl25 = ev.nonlinear?.filter((r) => r.k === k25?.k) ?? [];
  const nonlinearNames = [...new Set((ev.nonlinear ?? []).map((n) => n.name))];
  const legacy = ev.legacyDominantShare;
  const legacyTop = legacy?.length ? { name: TRAITS[legacy.indexOf(Math.max(...legacy))].name, share: Math.max(...legacy) } : null;
  const quickAgree = distinctiveAgreementAt(model, 20);
  const domTop = TRAITS[ev.dominantShare.indexOf(Math.max(...ev.dominantShare))]?.name ?? "Neuroticism";
  const firstReverseN =
    model.order.findIndex((i) => model.items[i].trait === 1 && model.items[i].keyed === -1) + 1;
  const nlRows = (ev.nonlinear ?? []).filter((n) => ev.ks.includes(n.k));
  const nlFirst = ev.nonlinear?.[0]?.name;
  const accuracyData: AccuracyData = {
    perTrait: TRAITS.map((_, t) => model.stages.map((st) => st.traits[t].r2)),
    avg: model.stages.map((st) => mean(st.traits.map((t) => t.r2))),
    baseline: ev.baseline.map((b) => ({ k: b.k, r2: mean(b.r2) })),
    nonlinear: (ev.nonlinear ?? []).filter((n) => n.name === nlFirst).map((n) => ({ name: n.name, k: n.k, r2: mean(n.r2) })),
  };
  const C = ev.traitCorrelation;
  const s20 = ev.strength?.find((e) => e.k === 20);
  const s15 = ev.strength?.find((e) => e.k === 15);
  const shrink10 = ev.shrinkage?.find((e) => e.k === 10);
  const shrink20 = ev.shrinkage?.find((e) => e.k === 20);
  const worstGap = (e: NonNullable<typeof s20>) => {
    const gaps = e.strongLowRecall.map((l, t) => l - e.strongHighRecall[t]);
    const t = gaps.indexOf(Math.max(...gaps));
    return { t, hi: e.strongHighRecall[t], lo: e.strongLowRecall[t] };
  };
  const coverage = ev.strength?.length
    ? mean(ev.strength.flatMap((e) => e.coverage.filter((_, t) => model.stages[e.k - 1].traits[t].rmse > 0)))
    : null;
  const beatsBaseline = ev.linear.every((r) => {
    const b = ev.baseline.find((x) => x.k === r.k);
    return !b || mean(r.r2) > mean(b.r2);
  });

  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <header className="mx-auto max-w-[1240px] px-5 pb-12 pt-10 sm:px-8 md:pb-20 md:pt-16">
          <p className="kicker">Model card · v{model.version}</p>
          <h1 className="font-display mt-5 max-w-5xl text-[clamp(2.9rem,7.4vw,6.6rem)] leading-[0.92] tracking-[-0.025em]">
            How it works, <em className="text-ink-2">and how sure it is.</em>
          </h1>
          <p className="mt-8 max-w-2xl text-lg leading-relaxed text-ink-2">
            Everything on this page is generated from the same model file the test runs on, so the numbers here are the
            numbers you get.
          </p>
          {isStubModel && (
            <p className="mt-8 max-w-2xl rounded-2xl border border-dashed border-rule-strong p-4 font-mono text-sm text-ink-2" role="note">
              Preview build: this site is running a placeholder model (v{model.version}). Every figure below is a stand-in
              until the trained model is synced with <code>npm run sync-model</code>.
            </p>
          )}
        </header>

        <div className="mx-auto grid max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-12 px-5 sm:px-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-16">
          <MethodToc sections={SECTIONS} />

          <article className="min-w-0 max-w-[52rem]">
            <MethodTocMobile sections={SECTIONS} />
            {/* ----------------------------------------------------- summary */}
            <Section id="summary" n={1} title="In short">
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[20px] border border-rule bg-rule sm:grid-cols-4">
                <Stat label="Clean responses" value={ds.nClean ? fmtInt(ds.nClean) : "—"} />
                <Stat label="Held-out test set" value={ds.nTest ? fmtInt(ds.nTest) : "—"} />
                <Stat label="R² at 20 statements" value={fmtCoef(meanR2(model, 20))} />
                {quickAgree ? (
                  <Stat label={`Top trait agrees, ${quickAgree.k} statements`} value={fmtPct(quickAgree.agreement)} />
                ) : (
                  <Stat label="Top trait agrees, 25 statements" value={fmtPct(ev.dominantAgreement)} />
                )}
              </dl>
              <div className="prose-ed mt-8">
                <p>
                  You answer the first <em>k</em> statements of a fixed, data-chosen order. For each trait, a linear model
                  estimates what your score would be on the full 50-statement test, then compares it with the scores of real
                  people to give a percentile. Each estimate comes with its typical error, measured on people the model never
                  saw. At 50 statements, no model is involved: the test is scored exactly.
                </p>
              </div>
            </Section>

            {/* --------------------------------------------------------- bug */}
            <Section id="bug" n={2} title="What was wrong before">
              <div className="prose-ed">
                <p>
                  The first version of this project, a Streamlit app, reported a &ldquo;dominant&rdquo; trait, and gave
                  nearly everyone the same one.
                  {legacyTop ? (
                    <>
                      {" "}
                      Replaying its code on held-out respondents, it named <strong>{legacyTop.name}</strong> for{" "}
                      {fmtPct(legacyTop.share)} of them.
                    </>
                  ) : null}{" "}
                  Four problems stacked up:
                </p>
              </div>
              <ol className="mt-8 grid gap-4 sm:grid-cols-2">
                {[
                  [
                    "Scale mismatch",
                    "The input scaler was fit on centred answers (means near 0), but the app fed it raw 1–5 answers. Every input landed far outside the training range; answering all 2s, 3s, 4s or 5s produced identical predictions.",
                  ],
                  [
                    "A softmax across traits",
                    "The five saturated outputs went through a temperature-0.15 softmax, so whichever trait saturated highest won for nearly every input.",
                  ],
                  [
                    "Wrong direction",
                    "A textbook extravert scored lower on Extraversion than a textbook introvert (raw model output 0.64 vs 0.75), and lower than someone answering neutral to everything (0.97).",
                  ],
                  [
                    "The wrong question",
                    "Big Five traits are separate dimensions, each on its own scale (in this data they are only modestly correlated). Splitting 100% across them has no meaning: being high on one does not make you lower on another. Each needs its own scale, compared with other people.",
                  ],
                ].map(([h, p]) => (
                  <li key={h} className="rounded-[18px] border border-rule bg-card p-5">
                    <h3 className="font-display text-[1.7rem] leading-tight">{h}</h3>
                    <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">{p}</p>
                  </li>
                ))}
              </ol>
              <div className="prose-ed mt-8">
                <p>
                  The rebuild drops the softmax, trains on correctly scaled answers, reports every trait as a percentile on
                  its own scale, and picks the &ldquo;most distinctive&rdquo; trait by distance from the median rather than by
                  the largest raw number. The chart below shows how often each trait comes out on top for held-out
                  respondents, before and after.
                </p>
              </div>
              <div className="mt-8 rounded-[20px] border border-rule p-5 sm:p-7">
                <DominantShare current={ev.distinctiveShare ?? ev.dominantShare} legacy={legacy} />
                <p className="mt-5 text-xs leading-relaxed text-ink-3">
                  {legacy ? "Old app: the original Streamlit pipeline replayed on held-out respondents. " : ""}
                  {ev.distinctiveShare
                    ? `Rebuilt: the trait furthest from the median after ${k25?.k ?? 25} statements, as named on your results.`
                    : `Rebuilt: the trait with the highest percentile after ${k25?.k ?? 25} statements.`}
                </p>
                {legacyTop && legacyTop.name !== "Agreeableness" && (
                  <p className="mt-3 text-xs leading-relaxed text-ink-3">
                    Note: the original issue reported Agreeableness; a replay of the committed code gives{" "}
                    {legacyTop.name}. Either way, the output was essentially constant.
                  </p>
                )}
              </div>
            </Section>

            {/* -------------------------------------------------------- data */}
            <Section id="data" n={3} title="Data">
              <div className="prose-ed">
                <p>
                  Training data is the{" "}
                  <a className="link" href={CITATIONS.dataset.url} target="_blank" rel="noreferrer">
                    Open Psychometrics IPIP-FFM dataset
                  </a>
                  : anonymous responses to the same 50 statements, collected online between 2016 and 2018 and released for
                  research. Responses were cleaned before use:
                </p>
              </div>
              {ds.cleaning?.length ? (
                <table className="mt-6 w-full text-sm" data-testid="cleaning-table">
                  <thead>
                    <tr className="border-b border-rule-strong text-left text-ink-3">
                      <th className="py-2 font-normal">Step</th>
                      <th className="py-2 pl-6 text-right font-normal">Removed</th>
                      <th className="py-2 pl-6 text-right font-normal">Remaining</th>
                    </tr>
                  </thead>
                  <tbody className="tabular">
                    {ds.cleaning.map((c) => {
                      const label = cleaningLabel(c.step);
                      return (
                        <tr key={c.step} className="border-b border-rule">
                          <td className="py-2.5 pr-2">
                            {label.text}
                            {label.code && (
                              <>
                                {" "}
                                <code className="whitespace-nowrap font-mono text-xs text-ink-3">{label.code}</code>
                              </>
                            )}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pl-6 text-right font-mono text-ink-2">
                            {c.removed ? fmtInt(c.removed) : <span aria-label="none">—</span>}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pl-6 text-right font-mono">
                            {c.remaining != null ? fmtInt(c.remaining) : ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <ul className="mt-6 space-y-2 text-ink-2">
                  {[
                    "Kept only responses from network addresses that submitted once (IPC = 1).",
                    "Dropped responses with any statement left blank.",
                    "Dropped straight-liners who gave the same answer to all 50.",
                    "Dropped implausibly fast or slow sittings (under 50 seconds or over an hour).",
                  ].map((s) => (
                    <li key={s} className="flex gap-3">
                      <span aria-hidden className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-ink-3" />
                      {s}
                    </li>
                  ))}
                </ul>
              )}
              <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-[20px] border border-rule bg-rule sm:grid-cols-4">
                <Stat label="Raw rows" value={ds.nRaw ? fmtInt(ds.nRaw) : "—"} />
                <Stat label="After cleaning" value={ds.nClean ? fmtInt(ds.nClean) : "—"} />
                <Stat label="Training" value={ds.nTrain ? fmtInt(ds.nTrain) : "—"} />
                <Stat label="Held-out test" value={ds.nTest ? fmtInt(ds.nTest) : "—"} />
              </dl>
            </Section>

            {/* ----------------------------------------------------- scoring */}
            <Section id="scoring" n={4} title="Scoring">
              <div className="prose-ed">
                <p>
                  The ground truth is standard IPIP scoring: each trait is the mean of its ten statements on the 1–5 scale,
                  with reverse-keyed statements counted as <code>6 − answer</code>. Percentiles compare that score with the
                  training sample (1,001 stored quantiles per trait, interpolated linearly).
                </p>
              </div>
              {/* phones: one row of ten small keys per trait */}
              <ul className="mt-6 space-y-4 sm:hidden" aria-label="Keying of the ten statements for each trait (+ forward, − reverse)">
                {TRAITS.map((t, ti) => (
                  <li key={t.key} className={`trait-${t.key} border-t border-rule pt-3`}>
                    <p className="text-trait text-sm">{t.name}</p>
                    <ol className="mt-2 flex gap-1">
                      {model.items
                        .filter((it) => it.trait === ti)
                        .map((it, j) => (
                          <li
                            key={it.id}
                            className={`inline-flex h-[22px] w-[22px] items-center justify-center rounded-full font-mono text-xs font-semibold ${
                              it.keyed === 1 ? "bg-trait-ink text-paper" : "border border-trait text-trait"
                            }`}
                            title={`${it.id}: ${it.text}`}
                          >
                            <span aria-hidden>{it.keyed === 1 ? "+" : "−"}</span>
                            <span className="sr-only">
                              Statement {j + 1}: {it.keyed === 1 ? "forward" : "reverse"}
                            </span>
                          </li>
                        ))}
                    </ol>
                  </li>
                ))}
              </ul>
              <div className="relative mt-6 hidden sm:block">
                <table className="w-full text-sm">
                  <caption className="sr-only">Keying of the ten statements for each trait (+ forward, − reverse)</caption>
                  <thead>
                    <tr className="text-ink-3">
                      <th className="py-2 pr-4 text-left font-normal">Trait</th>
                      {Array.from({ length: 10 }, (_, i) => (
                        <th key={i} className="w-9 py-2 text-center font-mono text-xs font-normal">
                          {i + 1}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {TRAITS.map((t, ti) => (
                      <tr key={t.key} className={`trait-${t.key} border-t border-rule`}>
                        <th scope="row" className="text-trait py-2.5 pr-4 text-left font-normal">
                          {t.name}
                        </th>
                        {model.items
                          .filter((it) => it.trait === ti)
                          .map((it) => (
                            <td key={it.id} className="py-1.5 text-center" title={`${it.id}: ${it.text}`}>
                              <span
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-full font-mono text-sm font-semibold ${
                                  it.keyed === 1 ? "bg-trait-ink text-paper" : "border border-trait text-trait"
                                }`}
                              >
                                {it.keyed === 1 ? "+" : "−"}
                              </span>
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            {/* -------------------------------------------------- short form */}
            <Section id="short-form" n={5} title="The short form">
              <div className="prose-ed">
                <p>
                  <strong>Question order.</strong> Starting from nothing, the training code repeatedly adds the statement
                  that most improves the average R² of a linear model predicting all five full-scale scores. That greedy
                  order is fixed for everyone. Under a linear-Gaussian model, how much uncertainty is left after a set of
                  statements does not depend on the answers given, only on which statements were asked, so asking
                  adaptively gains nothing over a fixed order. The order itself is chosen greedily: a good approximation,
                  not a guaranteed optimum.
                </p>
                <p>
                  <strong>One model per length.</strong> For every prefix length <em>k</em> from 1 to 49 there is a separate
                  linear model per trait: <code>score = intercept + Σ weight × answer</code>, clipped to 1–5. Answers to
                  other traits&apos; statements are allowed to help, because traits correlate a little. At <em>k</em> = 50 the
                  standard scoring formula is used directly.
                </p>
                <p>
                  <strong>Explanations are exact.</strong> The &ldquo;what drove this&rdquo; list shows{" "}
                  <code>weight × (your answer − average answer)</code> for each statement. For a linear model these add up
                  exactly to the difference between your score and an average respondent&apos;s.
                </p>
                <p>
                  <strong>Uncertainty.</strong> The &ldquo;typical error&rdquo; is the residual standard deviation of the
                  short-form score on the held-out test set, for that trait and that number of statements. The band drawn
                  around each result is narrower or wider depending on where your estimate lands: for every length and
                  trait, training respondents are grouped by their predicted percentile, and the band spans the middle
                  68% of how far their full-test scores fell from the prediction.
                  {coverage !== null && (
                    <> On the held-out test set, {fmtPct(coverage)} of people land inside it on the full test.</>
                  )}{" "}
                  A single pooled band would be the wrong width near the ends of the scale, where scores cannot go
                  above 5 and a fixed number of points covers many more percentiles at the top than at the bottom.
                </p>
                <p>
                  <strong>Wording.</strong> A result reads &ldquo;Strongly&rdquo; when the estimate is beyond the 85th (or
                  15th) percentile and even the cautious end of its band is beyond the 80th (20th); &ldquo;Clearly&rdquo;
                  needs the 70th and 65th (30th and 35th); anything else is &ldquo;Leaning&rdquo;.
                  {s20 && (
                    <>
                      {" "}
                      At 20 statements, people told &ldquo;Strongly&rdquo; are on that side of the 70th (30th) percentile
                      on the full test at least {fmtPct(Math.min(...s20.strongHighPrecision, ...s20.strongLowPrecision))}{" "}
                      of the time.
                    </>
                  )}
                </p>
              </div>
              <details className="group mt-8 rounded-[18px] border border-rule bg-card">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-5 py-3 [&::-webkit-details-marker]:hidden">
                  <span className="font-medium">The full question order</span>
                  <span aria-hidden className="text-ink-3 transition-transform group-open:rotate-180">
                    ↓
                  </span>
                </summary>
                <ol className="grid gap-x-8 border-t border-rule px-5 py-4 text-sm sm:grid-cols-2">
                  {model.order.map((idx, j) => {
                    const it = model.items[idx];
                    const t = TRAITS[it.trait];
                    return (
                      <li key={idx} className={`trait-${t.key} flex gap-3 border-b border-rule py-2`}>
                        <span className="w-6 shrink-0 font-mono text-xs text-ink-3 tabular">{j + 1}</span>
                        <span aria-hidden className="mt-[0.45em] h-2 w-2 shrink-0 rounded-full bg-trait" />
                        <span className="text-ink-2">
                          {it.text} <span className="sr-only">({t.name}{it.keyed === -1 ? ", reverse-keyed" : ""})</span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </details>
            </Section>

            {/* ---------------------------------------------------- accuracy */}
            <Section id="accuracy" n={6} title="Accuracy">
              <div className="prose-ed">
                <p>
                  All figures are measured on the held-out test set: R² is the share of variance in the full 50-statement
                  score that the short form explains, RMSE its typical error in points on the 1–5 scale.
                </p>
              </div>
              <div className="mt-8">
                <AccuracyChart data={accuracyData} />
              </div>

              <h3 className="font-display mt-12 text-[1.9rem]">R² by trait</h3>
              <div className="relative mt-4">
                <table className="w-full text-sm tabular">
                  <thead>
                    <tr className="border-b border-rule-strong text-ink-3">
                      <th className="py-2 pr-3 text-left font-normal">
                        <span className="sm:hidden">Qs</span>
                        <span className="hidden sm:inline">Questions</span>
                      </th>
                      {TRAITS.map((t) => (
                        <th key={t.key} className={`trait-${t.key} text-trait py-2 pl-2 text-right font-normal`}>
                          <abbr title={t.name} className="no-underline sm:hidden" aria-label={t.name}>
                            {t.letter}
                          </abbr>
                          <span className="hidden sm:inline lg:hidden">{t.name === "Conscientiousness" ? "Conscient." : t.name}</span>
                          <span className="hidden lg:inline">{t.name}</span>
                        </th>
                      ))}
                      <th className="py-2 pl-3 text-right font-normal text-ink">Mean</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ev.linear.map((r) => (
                      <tr key={r.k} className="border-b border-rule">
                        <td className="py-2.5 pr-3 font-mono">{r.k}</td>
                        {r.r2.map((v, i) => (
                          <td key={i} className="py-2.5 pl-2 text-right font-mono text-ink-2">
                            {fmtCoef(v)}
                          </td>
                        ))}
                        <td className="py-2.5 pl-3 text-right font-mono font-medium">{fmtCoef(mean(r.r2))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className="font-display mt-12 text-[1.9rem]">Against the alternatives</h3>
              <p className="mt-2 text-sm text-ink-3">Mean across the five traits, held-out test set.</p>
              {(
                [
                  ["r2", "R² (higher is better)", (x: number) => fmtCoef(x)],
                  ["rmse", "RMSE in points on the 1–5 scale (lower is better)", (x: number) => x.toFixed(3)],
                ] as const
              ).map(([metric, caption, f]) => (
                <table key={metric} className="mt-6 w-full text-sm tabular">
                  <caption className="mb-2 text-left text-sm text-ink-2">{caption}</caption>
                  <thead>
                    <tr className="border-b border-rule-strong text-ink-3">
                      <th className="py-2 pr-3 text-left font-normal">
                        <span className="sm:hidden">Qs</span>
                        <span className="hidden sm:inline">Questions</span>
                      </th>
                      <th className="py-2 pl-2 text-right font-normal text-ink">Linear</th>
                      <th className="py-2 pl-2 text-right font-normal">Prorated</th>
                      {nonlinearNames.map((n) => (
                        <th key={n} className="py-2 pl-2 text-right font-normal">
                          {n}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ev.linear.map((r) => {
                      const b = ev.baseline.find((x) => x.k === r.k);
                      return (
                        <tr key={r.k} className="border-b border-rule">
                          <td className="py-2.5 pr-3 font-mono">{r.k}</td>
                          <td className="py-2.5 pl-2 text-right font-mono font-medium">{f(mean(r[metric]))}</td>
                          <td className="py-2.5 pl-2 text-right font-mono text-ink-2">{b ? f(mean(b[metric])) : "—"}</td>
                          {nonlinearNames.map((n) => {
                            const x = nlRows.find((y) => y.name === n && y.k === r.k);
                            return (
                              <td key={n} className="py-2.5 pl-2 text-right font-mono text-ink-2">
                                {x ? f(mean(x[metric])) : "—"}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}
              <div className="prose-ed mt-6">
                <p>
                  The &ldquo;prorated&rdquo; baseline scores only the statements you answered for each trait, falling back to
                  the population mean for traits with none.{" "}
                  {beatsBaseline
                    ? "The learned order and weights beat it at every length tested."
                    : "It is shown for comparison; see the table for where each approach wins."}
                  {nl25.length > 0 && k25 && (
                    <>
                      {" "}
                      At {k25.k} statements, {nl25[0].name} reaches a mean R² of {r2Pair(mean(nl25[0].r2), mean(k25.r2))[0]}{" "}
                      against {r2Pair(mean(nl25[0].r2), mean(k25.r2))[1]} for the linear model, a gap of{" "}
                      {(mean(nl25[0].r2) - mean(k25.r2)).toFixed(3)}. The site ships the linear model because it is tiny,
                      runs instantly in the browser, and its explanations are exact.
                    </>
                  )}
                </p>
              </div>
            </Section>

            {/* --------------------------------------------------------- bias */}
            <Section id="bias" n={7} title="Bias check">
              <div className="prose-ed">
                <p>
                  A fair test should not favour one trait. The results page names your most <em>distinctive</em> trait,
                  the one whose percentile is furthest from 50.{" "}
                  {ev.distinctiveShare ? (
                    <>
                      Across held-out respondents answering {k25?.k ?? 25} statements, each trait gets that pick for
                      between {fmtPct(Math.min(...ev.distinctiveShare))} and {fmtPct(Math.max(...ev.distinctiveShare))}{" "}
                      of them, close to an even 20%.
                    </>
                  ) : null}
                </p>
                <p>
                  Simply taking the <em>highest</em> percentile would not be even: it lands on each trait for between{" "}
                  {fmtPct(Math.min(...ev.dominantShare))} and {fmtPct(Math.max(...ev.dominantShare))} of people, with{" "}
                  {domTop} on top most often. That is not a model bias, and not a matter of the score distributions
                  having different shapes (after the percentile transform every trait is close to uniform). It comes from
                  how the traits correlate. Neuroticism runs opposite to Extraversion and Conscientiousness
                  {C ? ` (r = ${corr(C, 1, 0)} and ${corr(C, 1, 3)})` : ""} and is barely related to the other two, so it
                  has the most negative ties to the rest: when the others are low, Neuroticism is often the highest.
                  Agreeableness goes with Extraversion{C ? ` (r = ${corr(C, 0, 2)})` : ""}, so the two tend to be high
                  together and split the wins.
                  {ev.fullScaleDominantShare ? (
                    <>
                      {" "}
                      Exact scoring of all 50 statements gives the same pattern (Neuroticism highest for{" "}
                      {fmtPct(ev.fullScaleDominantShare[1])}).
                    </>
                  ) : null}
                </p>
                <p>
                  How often does the short form pick the same trait as the full 50-statement test? For the highest
                  percentile at {k25?.k ?? 25} statements, {fmtPct(ev.dominantAgreement)}. For the most distinctive trait,
                  which is what you see, it depends on how many statements you answer:
                </p>
              </div>
              {ev.byK?.length ? (
                <table className="mt-6 w-full text-sm tabular">
                  <caption className="sr-only">
                    Share of held-out respondents whose most distinctive trait matches the full test, by test length
                  </caption>
                  <thead>
                    <tr className="border-b border-rule-strong text-left text-ink-3">
                      <th className="py-2 pr-3 font-normal">Statements answered</th>
                      <th className="py-2 text-right font-normal">Same most-distinctive trait as the full test</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ev.byK.map((r) => (
                      <tr key={r.k} className="border-b border-rule">
                        <td className="py-2.5 pr-3 font-mono">
                          {r.k}
                          {r.k === 20 ? <span className="ml-2 font-sans text-xs text-ink-3">Quick</span> : null}
                          {r.k === 30 ? <span className="ml-2 font-sans text-xs text-ink-3">Standard</span> : null}
                        </td>
                        <td className="py-2.5 text-right font-mono">{fmtPct(r.distinctiveAgreement)}</td>
                      </tr>
                    ))}
                    <tr className="border-b border-rule">
                      <td className="py-2.5 pr-3 font-mono">
                        50<span className="ml-2 font-sans text-xs text-ink-3">Full</span>
                      </td>
                      <td className="py-2.5 text-right font-mono">100%</td>
                    </tr>
                  </tbody>
                </table>
              ) : null}
              <div className="prose-ed mt-6">
                <p>Chance would be 20%. When a profile has two traits about equally far from the middle, the pick can flip
                  with a few more answers, which is why the results page always shows all five.</p>
              </div>
            </Section>

            {/* ------------------------------------------------------- limits */}
            <Section id="limits" n={8} title="Limitations">
              <dl className="border-b border-rule">
                {[
                  ["A self-selected sample.", "People who take an online personality test are not everyone. Percentiles are relative to that group, which does not represent any one country or age group."],
                  ["Self-report.", "The test measures how you describe yourself, which is related to, but not the same as, how you behave or how others see you."],
                  ["Short forms trade accuracy for time.", `At 20 statements the typical error is about ±${meanRmse(model, 20).toFixed(2)} points. The band is honest about that; take small differences between traits lightly.`],
                  ["The error band is a likely range.", `It covers about two in three people with an estimate like yours${coverage !== null ? ` (${fmtPct(coverage)} on held-out data)` : ""}, so about one in three land outside it. It depends on where your estimate lands, not on the rest of your answer pattern.`],
                  ["High scores are worded more cautiously.", s20 && s15 ? `Near the top of the scale, full-test scores bunch up below the ceiling of 5, most of all for Agreeableness and Openness, so the short form separates high scorers less well than low scorers. At 20 statements, ${fmtPct(worstGap(s20).hi)} of people truly in the top 5% for ${TRAITS[worstGap(s20).t].name} are told “Strongly high”, against ${fmtPct(worstGap(s20).lo)} of the bottom 5% told “Strongly low”. Finishing early widens the gap: at 15 statements it is ${fmtPct(worstGap(s15).hi)} against ${fmtPct(worstGap(s15).lo)} for ${TRAITS[worstGap(s15).t].name}.` : "Near the top of the scale the short form separates people less well than near the bottom, so high scores are worded a little more cautiously than low ones."],
                  ["Very high percentiles read a little low.", shrink10 && shrink20 ? `The percentile shown is that of the predicted score, and a short-form prediction is pulled toward the average. On Openness and Agreeableness this understates very high percentiles by a few points: with 10 statements nobody is shown above about the ${ordinal(Math.max(shrink10.maxPercentile[2], shrink10.maxPercentile[4]))}, and at 20 statements people shown at the 90th or above for Openness are truly at a median of the ${ordinal(shrink20.topTrueMedian[4])} (shown ${ordinal(shrink20.topShownMedian[4])}). The band reaches up to cover this.` : "The percentile shown is that of the predicted score, which a short form pulls toward the average, so very high percentiles on Openness and Agreeableness read a few points low at short lengths."],
                  ["Answer style matters.", `People who gave the same answer to everything were removed from the training data, so a result built from identical or almost identical answers is not meaningful, and the results page says so. Agreeing (or disagreeing) with nearly everything also skews short forms, Neuroticism most: its first reverse-worded statement is number ${firstReverseN} in the order, so shorter tests cannot balance it out. The results page flags that pattern too.`],
                  ["Not clinical, not for selection.", "Nothing here diagnoses anything, and Big Five scores should not be used to make decisions about people, such as hiring."],
                  ["Traits are not destiny.", "They shift gradually over a lifetime and vary with context. A percentile is a description of tendencies, not a fixed label."],
                ].map(([h, p]) => (
                  <div key={h} className="grid gap-x-8 gap-y-1.5 border-t border-rule py-5 sm:grid-cols-[13rem_minmax(0,1fr)]">
                    <dt className="font-display text-[1.45rem] leading-tight">{h}</dt>
                    <dd className="leading-relaxed text-ink-2">{p}</dd>
                  </div>
                ))}
              </dl>
            </Section>

            {/* ------------------------------------------------------ credits */}
            <Section id="credits" n={9} title="Credits & privacy">
              <div className="prose-ed">
                <p>
                  The 50 statements are the{" "}
                  <a className="link" href={CITATIONS.ipip.url} target="_blank" rel="noreferrer">
                    International Personality Item Pool
                  </a>{" "}
                  Big-Five Factor Markers, in the public domain. {CITATIONS.goldberg.label}{" "}
                  <a className="link" href={CITATIONS.goldberg.url} target="_blank" rel="noreferrer">
                    doi:10.1037/1040-3590.4.1.26
                  </a>
                  .
                </p>
                <p>
                  Response data: {CITATIONS.dataset.label}{" "}
                  <span className="whitespace-nowrap">
                    (
                    <a className="link inline-block py-1" href={ds.url || CITATIONS.dataset.url} target="_blank" rel="noreferrer">
                      download
                    </a>
                    ).
                  </span>{" "}
                  Thank you to everyone who contributed their answers.
                </p>
                <p>
                  <strong>Privacy.</strong> The site is static files. Scoring runs in your browser; no answers, results or
                  identifiers are sent anywhere, there are no cookies and no analytics. Share links carry answers after the{" "}
                  <code>#</code>, which browsers do not send to servers.
                </p>
                <p>
                  Model v{model.version}
                  {isStubModel ? " (placeholder)" : `, trained ${model.trainedAt.slice(0, 10)}`}.{" "}
                  <Link className="link" href="/test">
                    Take the test
                  </Link>
                  .
                </p>
              </div>
            </Section>
          </article>
        </div>
      </main>
      <SiteFooter version={model.version} />
    </>
  );
}

function Section({ id, n, title, children }: { id: string; n: number; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-8 border-t border-rule pb-16 pt-10 first:border-t-0 first:pt-0">
      <p className="kicker">{String(n).padStart(2, "0")}</p>
      <h2 className="font-display mt-3 text-[clamp(2.2rem,4.4vw,3.4rem)] leading-none tracking-[-0.015em]">{title}</h2>
      <div className="mt-8">{children}</div>
    </section>
  );
}

/** A stat card. The label takes up to two lines and the value sits on the card's
 * bottom edge, so values line up across a row whatever the label length. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col justify-between gap-2 bg-paper p-5">
      <dt className="text-xs leading-snug text-ink-3">{label}</dt>
      <dd className="num text-[2.1rem] leading-none tabular">{value}</dd>
    </div>
  );
}
