#!/usr/bin/env node
/**
 * Writes a structurally valid STUB src/data/model.json so the web app can be
 * built before the real model exists. It is NOT a trained model:
 *   - question order is a round-robin across traits,
 *   - each stage is plain prorated IPIP scoring of the answered items,
 *   - rmse / r2 / evaluation numbers are made up but plausible,
 *   - norms are a normal-ish distribution clipped to [1, 5].
 * Replace it with the real artifact via `npm run sync-model`.
 *
 * Usage: node scripts/make-stub-model.mjs [--force]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeRuntimeModel } from "./make-runtime-model.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "src", "data", "model.json");

if (existsSync(out) && !process.argv.includes("--force")) {
  const current = JSON.parse(readFileSync(out, "utf8"));
  if (!String(current.version).endsWith("-stub")) {
    console.error(
      `Refusing to overwrite a real model (version ${current.version}). Pass --force to do it anyway.`,
    );
    process.exit(1);
  }
}

const QUESTIONS = [
  "I am the life of the party.",
  "I don't talk a lot.",
  "I feel comfortable around people.",
  "I keep in the background.",
  "I start conversations.",
  "I have little to say.",
  "I talk to a lot of different people at parties.",
  "I don't like to draw attention to myself.",
  "I don't mind being the center of attention.",
  "I am quiet around strangers.",
  "I get stressed out easily.",
  "I am relaxed most of the time.",
  "I worry about things.",
  "I seldom feel blue.",
  "I am easily disturbed.",
  "I get upset easily.",
  "I change my mood a lot.",
  "I have frequent mood swings.",
  "I get irritated easily.",
  "I often feel blue.",
  "I feel little concern for others.",
  "I am interested in people.",
  "I insult people.",
  "I sympathize with others' feelings.",
  "I am not interested in other people's problems.",
  "I have a soft heart.",
  "I am not really interested in others.",
  "I take time out for others.",
  "I feel others' emotions.",
  "I make people feel at ease.",
  "I am always prepared.",
  "I leave my belongings around.",
  "I pay attention to details.",
  "I make a mess of things.",
  "I get chores done right away.",
  "I often forget to put things back in their proper place.",
  "I like order.",
  "I shirk my duties.",
  "I follow a schedule.",
  "I am exacting in my work.",
  "I have a rich vocabulary.",
  "I have difficulty understanding abstract ideas.",
  "I have a vivid imagination.",
  "I am not interested in abstract ideas.",
  "I have excellent ideas.",
  "I do not have a good imagination.",
  "I am quick to understand things.",
  "I use difficult words.",
  "I spend time reflecting on things.",
  "I am full of ideas.",
];

const TRAITS = [
  { key: "extraversion", code: "EXT", name: "Extraversion" },
  { key: "neuroticism", code: "EST", name: "Neuroticism" },
  { key: "agreeableness", code: "AGR", name: "Agreeableness" },
  { key: "conscientiousness", code: "CSN", name: "Conscientiousness" },
  { key: "openness", code: "OPN", name: "Openness" },
];

const KEYS = {
  EXT: "+-+-+-+-+-",
  EST: "+-+-++++++",
  AGR: "-+-+-+-+++",
  CSN: "+-+-+-+-++",
  OPN: "+-+-+-++++",
};

const items = QUESTIONS.map((text, index) => {
  const trait = Math.floor(index / 10);
  const code = TRAITS[trait].code;
  const keyed = KEYS[code][index % 10] === "+" ? 1 : -1;
  return { index, id: `${code}${(index % 10) + 1}`, text, trait, keyed, mean: 3 };
});

// Round-robin order: EXT1, EST1, AGR1, CSN1, OPN1, EXT2, ...
const order = [];
for (let i = 0; i < 10; i++) for (let t = 0; t < 5; t++) order.push(t * 10 + i);

const round = (x, d = 6) => Math.round(x * 10 ** d) / 10 ** d;
const SD = 0.72;

const stages = [];
for (let k = 1; k <= 50; k++) {
  const prefix = order.slice(0, k);
  const traits = TRAITS.map((_, t) => {
    const mine = prefix.filter((i) => items[i].trait === t);
    const n = mine.length;
    if (n === 0) {
      return { intercept: 3, coef: prefix.map(() => 0), rmse: SD, r2: 0 };
    }
    let intercept = 0;
    const coef = prefix.map((i) => {
      if (items[i].trait !== t) return 0;
      if (items[i].keyed === -1) intercept += 6 / n;
      return round(items[i].keyed / n, 10);
    });
    const rmse = k === 50 ? 0 : round(SD * Math.sqrt(Math.max(0, (10 - n) / 10)) * 0.9 + (n < 10 ? 0.05 : 0), 4);
    return { intercept: round(intercept, 10), coef, rmse, r2: round(1 - (rmse * rmse) / (SD * SD), 4) };
  });
  stages.push({ k, traits });
}

// Inverse standard normal CDF (Acklam's rational approximation).
function invNorm(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

const NORM_MEANS = [3.0, 3.1, 3.8, 3.3, 3.9];
const norms = NORM_MEANS.map((mean) => {
  const quantiles = [];
  for (let i = 0; i <= 1000; i++) {
    if (i === 0) quantiles.push(1);
    else if (i === 1000) quantiles.push(5);
    else quantiles.push(round(Math.min(5, Math.max(1, mean + SD * invNorm(i / 1000))), 6));
  }
  return { mean, sd: SD, quantiles };
});

const ks = [10, 15, 20, 25, 30, 40];
const pick = (k, f) => stages[k - 1].traits.map(f);
const evaluation = {
  ks,
  linear: ks.map((k) => ({ k, r2: pick(k, (t) => t.r2), rmse: pick(k, (t) => t.rmse) })),
  nonlinear: ks.map((k) => ({
    name: "CatBoost (stub)",
    k,
    r2: pick(k, (t) => round(t.r2 + 0.003, 4)),
    rmse: pick(k, (t) => round(t.rmse * 0.99, 4)),
  })),
  baseline: ks.map((k) => ({
    k,
    r2: pick(k, (t) => round(Math.max(0, t.r2 - 0.08), 4)),
    rmse: pick(k, (t) => round(t.rmse * 1.15, 4)),
  })),
  dominantShare: [0.21, 0.19, 0.18, 0.2, 0.22],
  dominantAgreement: 0.71,
  legacyDominantShare: [0, 0, 1, 0, 0],
};

const model = {
  version: "0.0.0-stub",
  trainedAt: new Date(0).toISOString(),
  dataset: {
    name: "STUB — not trained (Open Psychometrics IPIP-FFM)",
    url: "https://openpsychometrics.org/_rawdata/IPIP-FFM-data-8Nov2018.zip",
    nRaw: 0,
    nClean: 0,
    nTrain: 0,
    nTest: 0,
  },
  traits: TRAITS,
  items,
  order,
  stages,
  norms,
  evaluation,
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(model) + "\n");
writeRuntimeModel();
console.log(`Wrote stub model to ${out}`);
