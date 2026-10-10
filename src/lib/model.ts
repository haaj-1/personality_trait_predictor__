/**
 * Pure, dependency-free inference for the short-form Big Five model.
 * Contract: see SPEC.md ("Artifact contract"). Nothing here touches the DOM
 * or the network; every function is deterministic in its inputs.
 */

export type TraitKey =
  | "extraversion"
  | "neuroticism"
  | "agreeableness"
  | "conscientiousness"
  | "openness";
export type TraitCode = "EXT" | "EST" | "AGR" | "CSN" | "OPN";

export type ModelJSON = {
  version: string;
  trainedAt: string;
  dataset: {
    name: string;
    url: string;
    nRaw: number;
    nClean: number;
    nTrain: number;
    nTest: number;
    /** Optional extra: per-step cleaning counts, rendered on /method when present. */
    cleaning?: { step: string; removed?: number; remaining?: number }[];
  };
  traits: { key: TraitKey; code: TraitCode; name: string }[];
  items: { index: number; id: string; text: string; trait: number; keyed: 1 | -1; mean: number }[];
  order: number[];
  stages: {
    k: number;
    traits: { intercept: number; coef: number[]; rmse: number; r2: number; band?: Band }[];
  }[];
  norms: { mean: number; sd: number; quantiles: number[] }[];
  evaluation: {
    ks: number[];
    linear: { k: number; r2: number[]; rmse: number[] }[];
    nonlinear?: { name: string; k: number; r2: number[]; rmse: number[] }[];
    baseline: { k: number; r2: number[]; rmse: number[] }[];
    dominantShare: number[];
    dominantAgreement: number;
    legacyDominantShare?: number[];
    /** Optional extras (v2.1+). "Distinctive" = furthest from the 50th percentile, as on the results card. */
    distinctiveShare?: number[];
    distinctiveAgreement?: number;
    fullScaleDominantShare?: number[];
    byK?: {
      k: number;
      dominantShare: number[];
      dominantAgreement: number;
      distinctiveShare: number[];
      distinctiveAgreement: number;
    }[];
    /** Optional (v2.2+): how the "Strongly" wording performs on the test split, per benchmarked k. */
    strength?: {
      k: number;
      strongHighRecall: number[];
      strongLowRecall: number[];
      strongHighPrecision: number[];
      strongLowPrecision: number[];
      coverage: number[];
    }[];
    /** Optional (v2.2+): full-scale trait correlations (5 × 5, trait order). */
    traitCorrelation?: number[][];
    /** Optional (v2.2+): how far the shown percentile is pulled in at short lengths (test split). */
    shrinkage?: {
      k: number;
      maxPercentile: number[];
      shareAbove90: number[];
      topShownMedian: number[];
      topTrueMedian: number[];
    }[];
  };
  /**
   * Optional (v2.1+): per prefix length k (index k-1), the training range of the
   * mean raw answer (0.5% / 99.5% quantiles) and the 0.1% quantile of the answer SD.
   */
  responseStyle?: { k: number; meanLo: number; meanHi: number; sdLo: number }[];
};

/**
 * Optional (v2.2+) error band conditional on the prediction: at predicted
 * percentile `at[i]` (strictly increasing), the 16th / 84th percentiles of the
 * residual (true − predicted score, in score points) are `lo[i]` / `hi[i]`.
 * Interpolated linearly between entries and held constant beyond the ends.
 */
export type Band = { at: number[]; lo: number[]; hi: number[] };

/**
 * The slice of the model the test runner needs while answering
 * (src/data/model.runtime.json, written by scripts/make-runtime-model.mjs).
 * A full ModelJSON is assignable to it.
 */
export type RuntimeModel = {
  version: string;
  order: number[];
  items: { index: number; id: string; text: string; trait: number; keyed: 1 | -1 }[];
  stages: { k: number; traits: { rmse: number; r2: number }[] }[];
  norms: { sd: number }[];
};

/** Answers keyed by item index (0..49), each an integer 1..5. */
export type Answers = Readonly<Record<number, number>>;

export type Contribution = {
  itemIndex: number;
  text: string;
  answer: number;
  /** Signed effect on this trait's score, in 1-5 score points. */
  value: number;
};

export type TraitPrediction = {
  key: TraitKey;
  code: TraitCode;
  name: string;
  /** Predicted full-scale score, clipped to [1, 5]. */
  score: number;
  /** Percentile 0..100 against the training-population norm. */
  percentile: number;
  /** Residual SD of the short-form prediction (score points). 0 at k = 50. */
  rmse: number;
  r2: number;
  /**
   * Central 68% band in score and percentile space: from the stage's conditional
   * band when the model has one, else ±1 rmse. Always contains the point.
   */
  scoreBand: [number, number];
  percentileBand: [number, number];
  /** Score you'd get with every answer at the population mean. */
  baseline: number;
  /** Every non-zero contribution, sorted by |value| descending. */
  contributions: Contribution[];
};

export type Prediction = {
  k: number;
  version: string;
  traits: TraitPrediction[];
  /** Index of the trait whose percentile is furthest from 50. */
  mostDistinctive: number;
};

export const MIN_SCORE = 1;
export const MAX_SCORE = 5;

export function clip(x: number, lo = MIN_SCORE, hi = MAX_SCORE): number {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * CDF lookup: percentile (0..100) of `score` in a quantile table whose entry i
 * is the (i / (n-1))-quantile. Linear interpolation between neighbouring
 * quantiles. Where the score sits exactly on a run of tied quantiles (common,
 * since full-scale scores move in steps of 0.1) the midpoint of the run is
 * used, i.e. the mid-rank percentile.
 */
export function percentileOf(quantiles: readonly number[], score: number): number {
  const n = quantiles.length;
  if (n < 2) throw new Error("quantile table needs at least 2 entries");
  const last = n - 1;
  if (Number.isNaN(score)) return NaN;
  if (score < quantiles[0]) return 0;
  if (score > quantiles[last]) return 100;

  // lo = first index with q[i] >= score
  let a = 0;
  let b = last;
  while (a < b) {
    const mid = (a + b) >> 1;
    if (quantiles[mid] < score) a = mid + 1;
    else b = mid;
  }
  const lo = a;
  // hi = last index with q[i] <= score
  a = 0;
  b = last;
  while (a < b) {
    const mid = (a + b + 1) >> 1;
    if (quantiles[mid] > score) b = mid - 1;
    else a = mid;
  }
  const hi = a;

  let pos: number;
  if (lo <= hi) {
    pos = (lo + hi) / 2;
  } else {
    // q[hi] < score < q[lo], hi = lo - 1
    const x0 = quantiles[hi];
    const x1 = quantiles[lo];
    pos = hi + (score - x0) / (x1 - x0);
  }
  return (100 * pos) / last;
}

/** Piecewise-linear interpolation, constant beyond the ends (numpy `interp` semantics). */
export function interpClamped(x: number, xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let a = 0;
  let b = n - 1; // xs[a] <= x < xs[b]
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (xs[mid] <= x) a = mid;
    else b = mid;
  }
  return ys[a] + ((ys[b] - ys[a]) * (x - xs[a])) / (xs[b] - xs[a]);
}

function isValidAnswer(x: unknown): x is number {
  return typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 5;
}

/** Length of the longest prefix of `model.order` that has a valid answer. */
export function answeredPrefixLength(model: Pick<RuntimeModel, "order">, answers: Answers): number {
  let k = 0;
  while (k < model.order.length && isValidAnswer(answers[model.order[k]])) k++;
  return k;
}

/** Mean rmse across traits after k answers (k = 0 gives the population SD). */
export function meanRmse(model: Pick<RuntimeModel, "stages" | "norms">, k: number): number {
  if (k <= 0) return model.norms.reduce((s, n) => s + n.sd, 0) / model.norms.length;
  const stage = model.stages[Math.min(k, model.stages.length) - 1];
  return stage.traits.reduce((s, t) => s + t.rmse, 0) / stage.traits.length;
}

/** Mean R² across traits after k answers. */
export function meanR2(model: Pick<RuntimeModel, "stages">, k: number): number {
  if (k <= 0) return 0;
  const stage = model.stages[Math.min(k, model.stages.length) - 1];
  return stage.traits.reduce((s, t) => s + t.r2, 0) / stage.traits.length;
}

/**
 * Predict all five traits from the first k items of the model's question order.
 * Throws if any of those k items is missing or not an integer 1..5.
 */
export function predict(model: ModelJSON, answers: Answers, k: number): Prediction {
  if (!Number.isInteger(k) || k < 1 || k > model.stages.length) {
    throw new RangeError(`k must be an integer in 1..${model.stages.length}, got ${k}`);
  }
  const prefix = model.order.slice(0, k);
  for (const idx of prefix) {
    if (!isValidAnswer(answers[idx])) {
      throw new Error(`missing or invalid answer for item ${idx} (needed for k=${k})`);
    }
  }
  const stage = model.stages[k - 1];

  const traits = model.traits.map((trait, t): TraitPrediction => {
    const { intercept, coef, rmse, r2, band } = stage.traits[t];
    let raw = intercept;
    let baseline = intercept;
    const contributions: Contribution[] = [];
    for (let j = 0; j < k; j++) {
      const idx = prefix[j];
      const answer = answers[idx];
      const c = coef[j];
      raw += c * answer;
      baseline += c * model.items[idx].mean;
      const value = c * (answer - model.items[idx].mean);
      if (c !== 0 && value !== 0) {
        contributions.push({ itemIndex: idx, text: model.items[idx].text, answer, value });
      }
    }
    contributions.sort((x, y) => Math.abs(y.value) - Math.abs(x.value));

    const score = clip(raw);
    const q = model.norms[t].quantiles;
    const percentile = percentileOf(q, score);
    const [dLo, dHi] = band
      ? [interpClamped(percentile, band.at, band.lo), interpClamped(percentile, band.at, band.hi)]
      : [-rmse, rmse];
    const scoreBand: [number, number] = [clip(score + dLo), clip(score + dHi)];
    return {
      key: trait.key,
      code: trait.code,
      name: trait.name,
      score,
      percentile,
      rmse,
      r2,
      scoreBand,
      percentileBand: [percentileOf(q, scoreBand[0]), percentileOf(q, scoreBand[1])],
      baseline: clip(baseline),
      contributions,
    };
  });

  return { k, version: model.version, traits, mostDistinctive: mostDistinctiveIndex(traits) };
}

/** Trait whose percentile is furthest from the median (ties: first in trait order). */
export function mostDistinctiveIndex(traits: readonly { percentile: number }[]): number {
  let best = 0;
  for (let i = 1; i < traits.length; i++) {
    if (Math.abs(traits[i].percentile - 50) > Math.abs(traits[best].percentile - 50)) best = i;
  }
  return best;
}

export type ResponseCheck = {
  /** "invalid": the profile is not meaningful; "caution": unusual style, read with care. */
  status: "ok" | "caution" | "invalid";
  reason: "identical" | "flat" | "agree-all" | "disagree-all" | null;
  k: number;
  /** Mean and SD (population) of the raw 1-5 answers in the prefix. */
  mean: number;
  sd: number;
};

/** Fallbacks when the model carries no responseStyle table (e.g. the stub model). */
const FALLBACK_STYLE = { meanLo: 2.3, meanHi: 4.0, sdLo: 0.4 };

/**
 * Response-validity check on the first k answers of the order. Straight-liners
 * were removed from the training data, so constant or near-constant patterns
 * are out of distribution:
 *  - every answer identical (k >= 2)                     -> invalid ("identical")
 *  - answer SD below the 0.1% training quantile for k    -> invalid ("flat")
 *  - mean answer outside the 0.5-99.5% training range    -> caution ("agree-all" / "disagree-all")
 * Pure; assumes the prefix is fully answered (as `predict` does).
 */
export function checkResponses(model: ModelJSON, answers: Answers, k: number): ResponseCheck {
  const xs = model.order.slice(0, k).map((i) => answers[i]).filter(isValidAnswer);
  const n = xs.length;
  if (n === 0) return { status: "ok", reason: null, k, mean: NaN, sd: NaN };
  const mean = xs.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
  const style = model.responseStyle?.[n - 1] ?? FALLBACK_STYLE;
  const base = { k, mean, sd };
  if (n >= 2 && xs.every((v) => v === xs[0])) return { ...base, status: "invalid", reason: "identical" };
  if (n >= 2 && sd < style.sdLo) return { ...base, status: "invalid", reason: "flat" };
  if (mean > style.meanHi) return { ...base, status: "caution", reason: "agree-all" };
  if (mean < style.meanLo) return { ...base, status: "caution", reason: "disagree-all" };
  return { ...base, status: "ok", reason: null };
}

/**
 * How often the most-distinctive trait after k answers matches the one from
 * the full 50-statement test (held-out data), using the largest benchmarked
 * length <= k. 1 at k = 50; null when the model has no per-k table or k is
 * below every benchmarked length.
 */
export function distinctiveAgreementAt(model: ModelJSON, k: number): { k: number; agreement: number } | null {
  if (k >= model.order.length) return { k: model.order.length, agreement: 1 };
  const rows = (model.evaluation.byK ?? []).filter((r) => r.k <= k);
  if (!rows.length) return null;
  const r = rows.reduce((a, b) => (b.k > a.k ? b : a));
  return { k: r.k, agreement: r.distinctiveAgreement };
}

export type Strength = "Strongly" | "Clearly" | "Leaning";

/**
 * How firmly to word a result, judged on the point and the cautious end of
 * its (conditional) band: "Strongly" needs the point beyond the 85th / 15th
 * percentile and the cautious end beyond the 80th / 20th; "Clearly" needs
 * 70th / 30th and 65th / 35th; otherwise "Leaning". At k = 50 the band is the
 * point, so this reduces to the point thresholds. Mirrors `strength_of` in
 * ml/pipeline.py, which reports how often each label is right on held-out data
 * (model.json → evaluation.strength).
 */
export function strengthOf(percentile: number, band: readonly [number, number]): Strength {
  const lo = Math.min(band[0], band[1], percentile);
  const hi = Math.max(band[0], band[1], percentile);
  if (percentile >= 50) {
    if (percentile >= 85 && lo >= 80) return "Strongly";
    if (percentile >= 70 && lo >= 65) return "Clearly";
    return "Leaning";
  }
  if (percentile <= 15 && hi <= 20) return "Strongly";
  if (percentile <= 30 && hi <= 35) return "Clearly";
  return "Leaning";
}

export type Level = "low" | "middle" | "high";

/** Coarse reading of a percentile for copy: < 30 low, > 70 high, otherwise middle. */
export function levelOf(percentile: number): Level {
  if (percentile < 30) return "low";
  if (percentile > 70) return "high";
  return "middle";
}

/** 1 -> "1st", 22 -> "22nd", 73 -> "73rd", 11 -> "11th". */
export function ordinal(n: number): string {
  const v = Math.round(n);
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
  switch (v % 10) {
    case 1:
      return `${v}st`;
    case 2:
      return `${v}nd`;
    case 3:
      return `${v}rd`;
    default:
      return `${v}th`;
  }
}

/** Percentile shown to people: rounded, and kept within 1..99. */
export function displayPercentile(p: number): number {
  return Math.min(99, Math.max(1, Math.round(p)));
}
