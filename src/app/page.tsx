import type { Metadata } from "next";
import Link from "next/link";
import { DominantShare } from "@/components/DominantShare";
import { HeroPortrait } from "@/components/HeroPortrait";
import { LengthPicker } from "@/components/LengthPicker";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { MIN_ANSWERS, TRAITS } from "@/data/content";
import { isStubModel, model } from "@/lib/bundled";
import { fmtInt } from "@/lib/format";
import { meanRmse } from "@/lib/model";
import { pageOpenGraph, pageTwitter } from "@/lib/site";
import { lengthOptions } from "@/lib/stats";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: pageOpenGraph("/"),
  twitter: pageTwitter(),
};

export default function Home() {
  const options = lengthOptions(model);
  const quick = options[0];
  const people = model.dataset.nClean > 0 ? fmtInt(model.dataset.nClean) : null;
  const ev = model.evaluation;
  const legacyTop = topShare(ev.legacyDominantShare);
  // Rounded to the nearest 5 KB, the same figure the README quotes.
  const modelKb = Math.round(JSON.stringify(model).length / 5000) * 5;
  const rebuiltShare = ev.distinctiveShare ?? ev.dominantShare;

  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        {/* ------------------------------------------------------------ hero */}
        <section className="relative overflow-hidden">
          <div
            className="aura"
            aria-hidden
            style={{
              background:
                "radial-gradient(40% 50% at 78% 38%, color-mix(in oklab, var(--opn) 40%, transparent), transparent 70%), radial-gradient(35% 45% at 92% 70%, color-mix(in oklab, var(--ext) 35%, transparent), transparent 70%), radial-gradient(30% 40% at 62% 82%, color-mix(in oklab, var(--csn) 26%, transparent), transparent 70%)",
            }}
          />
          <div className="relative mx-auto grid max-w-[1240px] items-center gap-10 px-5 pb-16 pt-8 sm:px-8 md:pt-14 lg:grid-cols-[1.25fr_1fr] lg:gap-6 lg:pb-24">
            <div>
              <p className="kicker">
                <span className="kicker-seg">The Big Five</span> <span className="kicker-seg">· open data</span>{" "}
                <span className="kicker-seg">· runs in your browser</span>
              </p>
              <h1 className="font-display mt-6 text-[clamp(3.3rem,8.2vw,7.4rem)] leading-[0.92] tracking-[-0.025em]">
                A personality test that <em className="text-ink-2">shows its&nbsp;work.</em>
              </h1>
              <p className="mt-8 max-w-[34rem] text-[1.12rem] leading-relaxed text-ink-2 sm:text-[1.2rem]">
                Answer {quick.k} public-domain statements (or stop after {MIN_ANSWERS}). A model trained on{" "}
                {people ? `${people} real responses` : "hundreds of thousands of real responses"} places you on each of
                the five big dimensions of personality, with its margin of error and the answers that moved it.
              </p>
              <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/test#length=quick"
                  className="group inline-flex min-h-14 items-center justify-center gap-3 rounded-full bg-ink px-8 text-[1.05rem] font-medium text-paper transition-transform hover:-translate-y-0.5"
                >
                  Start the quick test
                  <span aria-hidden className="transition-transform duration-300 group-hover:translate-x-1">
                    →
                  </span>
                </Link>
                <a
                  href="#depth"
                  className="inline-flex min-h-14 items-center justify-center rounded-full border border-rule-strong px-7 text-[1.05rem] text-ink hover:bg-paper-2"
                >
                  Choose a length
                </a>
              </div>
              <p className="mt-6 font-mono text-xs text-ink-3">
                {quick.k} questions · ~{quick.minutes} min · no sign-up · nothing leaves your device
              </p>
            </div>
            <figure className="relative mx-auto w-full max-w-[560px]">
              <HeroPortrait />
              <figcaption className="kicker mt-1 text-center text-[0.7rem]">
                <span className="kicker-seg">Example profiles</span> <span className="kicker-seg">· percentiles</span>{" "}
                <span className="kicker-seg">· dashed ring = median</span>
              </figcaption>
            </figure>
          </div>

          {/* facts strip */}
          <div className="relative border-y border-rule bg-paper/60 backdrop-blur-[2px]">
            <dl className="mx-auto grid max-w-[1240px] grid-cols-2 gap-y-6 px-5 py-6 sm:px-8 md:grid-cols-4">
              <Fact label="Statements" value="50" note="IPIP, public domain" />
              <Fact label="Responses" value={people ?? "—"} note="Open Psychometrics training data" />
              <Fact label="Typical error" value={`±${meanRmse(model, quick.k).toFixed(2)}`} note={`points on a 1–5 scale, after ${quick.k} questions`} />
              <Fact label="Servers" value="0" note="inference in your browser" />
            </dl>
          </div>
        </section>

        {/* ----------------------------------------------------------- depth */}
        <section id="depth" className="mx-auto max-w-[1240px] scroll-mt-8 px-5 pt-24 sm:px-8 md:pt-32">
          <SectionHead
            kicker="01 — Choose your depth"
            title={
              <>
                Choose your <em>depth.</em>
              </>
            }
            lede="Every extra answer narrows the error bars. Stop whenever you like after ten; the result always says how sure it is."
          />
          <div className="mt-12">
            <LengthPicker options={options} />
          </div>
        </section>

        {/* ---------------------------------------------------------- traits */}
        <section className="mx-auto max-w-[1240px] px-5 pt-24 sm:px-8 md:pt-32">
          <SectionHead
            kicker="02 — The five traits"
            title={
              <>
                Five dimensions, <em>no&nbsp;verdicts.</em>
              </>
            }
            lede="Each trait is its own spectrum. Neither end is better; most people sit somewhere in the middle of most of them."
          />
          <ol className="mt-12 border-b border-rule">
            {TRAITS.map((t) => (
              <li
                key={t.key}
                className={`trait-${t.key} group grid gap-x-8 gap-y-3 border-t border-rule py-8 md:grid-cols-[4rem_minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1fr)] md:items-baseline md:py-10`}
              >
                <span className="text-trait inline-flex items-center gap-2 text-sm font-medium" aria-hidden>
                  <span className="h-2 w-2 rounded-full bg-trait" />
                  {t.letter}
                </span>
                <h3 className="font-display text-trait text-[2.6rem] leading-none sm:text-[3.2rem]">{t.name}</h3>
                <p className="max-w-md leading-relaxed text-ink-2">{t.definition}</p>
                <div className="flex items-center gap-3 text-sm md:justify-end">
                  <span className="text-ink-2">{t.low.label}</span>
                  <span
                    aria-hidden
                    className="h-[3px] w-16 rounded-full transition-all duration-500 group-hover:w-24"
                    style={{ background: "linear-gradient(90deg, color-mix(in oklab, var(--t) 22%, transparent), var(--t))" }}
                  />
                  <span className="text-ink">{t.high.label}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* --------------------------------------------------------- rebuilt */}
        <section className="mx-auto max-w-[1240px] px-5 pt-24 sm:px-8 md:pt-32">
          <div className="panel grid gap-12 overflow-hidden rounded-[28px] p-7 sm:p-10 lg:grid-cols-[1fr_1.05fr] lg:gap-16 lg:p-14">
            <div>
              <p className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-panel-ink/70">03 — Why it was rebuilt</p>
              <h2 className="font-display mt-6 text-[clamp(2.3rem,4.6vw,3.9rem)] leading-[0.98]">
                {legacyTop ? (
                  <>
                    The old version gave <span className="num">{Math.round(legacyTop.share * 100)}%</span> of people the same answer:{" "}
                    <em>{legacyTop.name}.</em>
                  </>
                ) : (
                  <>
                    The old version gave almost everyone <em>the same answer.</em>
                  </>
                )}
              </h2>
              <div className="mt-6 space-y-4 leading-relaxed text-panel-ink/80">
                <p>
                  It fed raw 1–5 answers into a scaler that expected centred data, so the model&apos;s outputs barely
                  moved from one person to the next. A softmax across the five traits then crowned whichever one
                  saturated highest.
                </p>
                <p>
                  The rebuild scores each trait on its own scale, compares you with real people, and checks that no
                  trait is favoured: across held-out respondents, each one is named the most distinctive roughly a fifth
                  of the time.
                </p>
              </div>
              <Link
                href="/method#bug"
                className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-full border border-panel-ink/30 px-6 hover:bg-panel-ink/10"
              >
                Read the full write-up <span aria-hidden>→</span>
              </Link>
            </div>
            <div className="self-center">
              <p className="mb-6 font-mono text-[0.72rem] uppercase tracking-[0.14em] text-panel-ink/70 [text-wrap:balance]">
                Share of people whose most distinctive trait is…
              </p>
              <DominantShare current={rebuiltShare} legacy={ev.legacyDominantShare} inverted />
              <p className="mt-4 text-xs leading-relaxed text-panel-ink/70">
                {ev.legacyDominantShare ? "Old app: its “dominant” trait, replayed on held-out respondents. " : ""}
                {ev.distinctiveShare
                  ? "Rebuilt model after 25 statements: the trait furthest from the median, as shown on your results."
                  : "Rebuilt model after 25 statements, trait with the highest percentile."}
              </p>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------- privacy */}
        <section id="privacy" className="mx-auto max-w-[1240px] scroll-mt-8 px-5 pt-24 sm:px-8 md:pt-32">
          <SectionHead
            kicker="04 — Privacy"
            title={
              <>
                Private <em>by construction.</em>
              </>
            }
            lede={`There is no server to send anything to. The model is about ${modelKb} KB of numbers that load with the page.`}
          />
          <div className="mt-12 grid gap-px overflow-hidden rounded-[22px] border border-rule bg-rule md:grid-cols-3">
            {[
              ["Runs on your device", "Scoring happens in your browser with the same arithmetic the training code used. You can read every line of it."],
              ["Nothing is stored", "No accounts, cookies, analytics or logs. Close the tab and your answers are gone."],
              ["You choose who sees it", "A share link carries your answers after the # in the address, which browsers never send to a server."],
            ].map(([h, p]) => (
              <div key={h} className="bg-paper p-7">
                <h3 className="font-display text-[1.8rem] leading-tight">{h}</h3>
                <p className="mt-3 leading-relaxed text-ink-2">{p}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ------------------------------------------------------------- cta */}
        <section className="mx-auto max-w-[1240px] px-5 pt-24 text-center sm:px-8 md:pt-36">
          <p className="kicker">Ready when you are</p>
          <p className="font-display mx-auto mt-5 max-w-3xl text-[clamp(2.6rem,6vw,5.2rem)] leading-[0.98]">
            <span className="num">{quick.k}</span>&nbsp;statements.{" "}
            <em className="text-ink-2">
              About&nbsp;<span className="num">{quick.minutes}</span>&nbsp;minutes.
            </em>
          </p>
          <Link
            href="/test#length=quick"
            className="group mt-10 inline-flex min-h-14 items-center justify-center gap-3 rounded-full bg-ink px-9 text-[1.05rem] font-medium text-paper transition-transform hover:-translate-y-0.5"
          >
            Begin <span aria-hidden className="transition-transform duration-300 group-hover:translate-x-1">→</span>
          </Link>
          {isStubModel && (
            <p className="mx-auto mt-8 max-w-md rounded-full border border-dashed border-rule-strong px-4 py-2 font-mono text-xs text-ink-3">
              Preview build: placeholder model (v{model.version}), numbers are not real.
            </p>
          )}
        </section>
      </main>
      <SiteFooter version={model.version} />
    </>
  );
}

function topShare(shares?: number[]) {
  if (!shares?.length) return null;
  const i = shares.indexOf(Math.max(...shares));
  return { name: TRAITS[i].name, share: shares[i] };
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="pr-4">
      <dt className="kicker">{label}</dt>
      <dd className="num mt-2 text-[2.3rem] leading-none tabular">{value}</dd>
      <dd className="mt-1.5 text-xs text-ink-3">{note}</dd>
    </div>
  );
}

function SectionHead({ kicker, title, lede }: { kicker: string; title: React.ReactNode; lede: string }) {
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-end">
      <div>
        <p className="kicker">{kicker}</p>
        <h2 className="font-display mt-4 text-[clamp(2.5rem,5.4vw,4.6rem)] leading-[0.95] tracking-[-0.02em]">{title}</h2>
      </div>
      <p className="max-w-md leading-relaxed text-ink-2 md:justify-self-end">{lede}</p>
    </div>
  );
}
