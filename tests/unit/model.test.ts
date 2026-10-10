import { describe, expect, it } from "vitest";
import {
  answeredPrefixLength,
  checkResponses,
  clip,
  distinctiveAgreementAt,
  interpClamped,
  levelOf,
  meanRmse,
  mostDistinctiveIndex,
  ordinal,
  percentileOf,
  predict,
  type ModelJSON,
} from "@/lib/model";
import { model as bundled } from "@/lib/bundled";

/** A tiny hand-checkable model: 5 traits, 50 items, simple stages. */
function toyModel(): ModelJSON {
  const traits = [
    { key: "extraversion", code: "EXT", name: "Extraversion" },
    { key: "neuroticism", code: "EST", name: "Neuroticism" },
    { key: "agreeableness", code: "AGR", name: "Agreeableness" },
    { key: "conscientiousness", code: "CSN", name: "Conscientiousness" },
    { key: "openness", code: "OPN", name: "Openness" },
  ] as ModelJSON["traits"];
  const items = Array.from({ length: 50 }, (_, i) => ({
    index: i,
    id: `I${i}`,
    text: `Question ${i}`,
    trait: Math.floor(i / 10),
    keyed: (i % 2 === 0 ? 1 : -1) as 1 | -1,
    mean: 3,
  }));
  const order = Array.from({ length: 50 }, (_, i) => 49 - i);
  const stages = Array.from({ length: 50 }, (_, s) => ({
    k: s + 1,
    traits: traits.map((_, t) => ({
      intercept: 1 + t * 0.1,
      coef: Array.from({ length: s + 1 }, (_, j) => (j === 0 ? 0.5 : j === 1 ? -0.25 : 0)),
      rmse: 0.3,
      r2: 0.8,
    })),
  }));
  // Uniform on [1, 5]: quantile i = 1 + 4 * i / 1000
  const quantiles = Array.from({ length: 1001 }, (_, i) => 1 + (4 * i) / 1000);
  const norms = traits.map(() => ({ mean: 3, sd: 1, quantiles }));
  return {
    version: "test",
    trainedAt: "2026-01-01",
    dataset: { name: "toy", url: "", nRaw: 0, nClean: 0, nTrain: 0, nTest: 0 },
    traits,
    items,
    order,
    stages,
    norms,
    evaluation: { ks: [], linear: [], baseline: [], dominantShare: [], dominantAgreement: 0 },
  };
}

describe("percentileOf", () => {
  const uniform = Array.from({ length: 1001 }, (_, i) => 1 + (4 * i) / 1000);

  it("interpolates linearly between quantiles", () => {
    expect(percentileOf(uniform, 3)).toBeCloseTo(50, 10);
    expect(percentileOf(uniform, 1.002)).toBeCloseTo(0.05, 10);
    expect(percentileOf(uniform, 4.5)).toBeCloseTo(87.5, 10);
  });

  it("clamps outside the table", () => {
    expect(percentileOf(uniform, 0.5)).toBe(0);
    expect(percentileOf(uniform, 9)).toBe(100);
    expect(percentileOf(uniform, 1)).toBe(0);
    expect(percentileOf(uniform, 5)).toBe(100);
  });

  it("uses the midpoint of a run of tied quantiles", () => {
    // 0..4 = 1, 5..9 = 2, 10 = 3   (11 entries -> step 10%)
    const q = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3];
    expect(percentileOf(q, 1)).toBeCloseTo(20, 10); // (0+4)/2 = 2 -> 20%
    expect(percentileOf(q, 2)).toBeCloseTo(70, 10); // (5+9)/2 = 7 -> 70%
    expect(percentileOf(q, 1.5)).toBeCloseTo(45, 10); // between idx 4 and 5
  });

  it("is monotone non-decreasing on the bundled norms", () => {
    for (const n of bundled.norms) {
      let prev = -1;
      for (let s = 0.9; s <= 5.1; s += 0.01) {
        const p = percentileOf(n.quantiles, s);
        expect(p).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = p;
      }
    }
  });
});

describe("predict", () => {
  const m = toyModel();
  const answers: Record<number, number> = {};
  m.order.forEach((idx, j) => (answers[idx] = (j % 5) + 1));

  it("computes intercept + Σ coef·answer along the question order", () => {
    // order[0]=49 answered 1, order[1]=48 answered 2
    const p = predict(m, answers, 2);
    // trait 0: 1 + 0.5*1 - 0.25*2 = 1.0
    expect(p.traits[0].score).toBeCloseTo(1.0, 12);
    // trait 4: 1.4 + 0.5 - 0.5 = 1.4
    expect(p.traits[4].score).toBeCloseTo(1.4, 12);
  });

  it("clips scores to [1, 5]", () => {
    const low = { ...answers, 49: 1, 48: 5 };
    expect(predict(m, low, 2).traits[0].score).toBe(1); // 1 + 0.5 - 1.25 < 1
    const hi = toyModel();
    hi.stages[1].traits[0].intercept = 10;
    expect(predict(hi, answers, 2).traits[0].score).toBe(5);
  });

  it("returns percentiles from the norm CDF", () => {
    const p = predict(m, answers, 2);
    expect(p.traits[4].percentile).toBeCloseTo(10, 8); // 1.4 on uniform [1,5]
  });

  it("explains the score exactly: baseline + Σ contributions = score (unclipped)", () => {
    const a = { ...answers, 49: 5, 48: 2 };
    const p = predict(m, a, 2);
    for (const t of p.traits) {
      const sum = t.contributions.reduce((s, c) => s + c.value, 0);
      expect(t.baseline + sum).toBeCloseTo(t.score, 12);
    }
    // contribution = coef * (answer - mean)
    expect(p.traits[0].contributions[0]).toMatchObject({ itemIndex: 49, answer: 5 });
    expect(p.traits[0].contributions[0].value).toBeCloseTo(0.5 * (5 - 3), 12);
  });

  it("sorts contributions by absolute size", () => {
    const p = predict(m, { ...answers, 49: 4, 48: 1 }, 2);
    const vals = p.traits[0].contributions.map((c) => Math.abs(c.value));
    expect(vals).toEqual([...vals].sort((x, y) => y - x));
  });

  it("produces a ±rmse band around the score", () => {
    const p = predict(m, answers, 2);
    const t = p.traits[4];
    expect(t.scoreBand[0]).toBeCloseTo(1.1, 12);
    expect(t.scoreBand[1]).toBeCloseTo(1.7, 12);
    expect(t.percentileBand[0]).toBeLessThanOrEqual(t.percentile);
    expect(t.percentileBand[1]).toBeGreaterThanOrEqual(t.percentile);
  });

  it("uses the conditional band when the stage has one", () => {
    const mb = toyModel();
    // wider above the median than below it; constant beyond the ends
    mb.stages[1].traits[4].band = { at: [10, 90], lo: [-0.1, -0.5], hi: [0.2, 0.6] };
    const t = predict(mb, answers, 2).traits[4]; // score 1.4, percentile 10 -> lo -0.1, hi +0.2
    expect(t.scoreBand[0]).toBeCloseTo(1.3, 12);
    expect(t.scoreBand[1]).toBeCloseTo(1.6, 12);
    const t2 = predict(mb, { ...answers, 49: 5 }, 2).traits[4]; // score 3.4 -> percentile 60
    expect(t2.percentile).toBeCloseTo(60, 8);
    expect(t2.scoreBand[0]).toBeCloseTo(3.4 - 0.35, 12);
    expect(t2.scoreBand[1]).toBeCloseTo(3.4 + 0.45, 12);
  });

  it("interpClamped interpolates and holds the ends", () => {
    expect(interpClamped(-1, [0, 10, 20], [1, 3, 2])).toBe(1);
    expect(interpClamped(5, [0, 10, 20], [1, 3, 2])).toBeCloseTo(2, 12);
    expect(interpClamped(15, [0, 10, 20], [1, 3, 2])).toBeCloseTo(2.5, 12);
    expect(interpClamped(10, [0, 10, 20], [1, 3, 2])).toBe(3);
    expect(interpClamped(99, [0, 10, 20], [1, 3, 2])).toBe(2);
    expect(interpClamped(4, [7], [2])).toBe(2);
  });

  it("rejects bad k and missing answers", () => {
    expect(() => predict(m, answers, 0)).toThrow(RangeError);
    expect(() => predict(m, answers, 51)).toThrow(RangeError);
    expect(() => predict(m, answers, 2.5)).toThrow(RangeError);
    expect(() => predict(m, { 49: 3 }, 2)).toThrow(/item 48/);
    expect(() => predict(m, { ...answers, 48: 6 }, 2)).toThrow(/item 48/);
  });

  it("matches exact IPIP scoring at k = 50 with the bundled model", () => {
    const keys = bundled.items.map((it) => it.keyed);
    const a: Record<number, number> = {};
    for (let i = 0; i < 50; i++) a[i] = ((i * 7) % 5) + 1;
    const p = predict(bundled, a, 50);
    for (let t = 0; t < 5; t++) {
      let s = 0;
      for (let i = t * 10; i < t * 10 + 10; i++) s += keys[i] === 1 ? a[i] : 6 - a[i];
      expect(p.traits[t].score).toBeCloseTo(s / 10, 6);
      expect(p.traits[t].rmse).toBe(0);
    }
  });
});

describe("helpers", () => {
  const m = toyModel();

  it("answeredPrefixLength stops at the first gap in question order", () => {
    expect(answeredPrefixLength(m, {})).toBe(0);
    expect(answeredPrefixLength(m, { 49: 3, 48: 4, 46: 2 })).toBe(2);
    expect(answeredPrefixLength(m, { 49: 3, 48: 9 })).toBe(1);
  });

  it("mostDistinctiveIndex uses distance from 50, not the maximum", () => {
    expect(mostDistinctiveIndex([{ percentile: 80 }, { percentile: 5 }, { percentile: 60 }])).toBe(1);
    expect(mostDistinctiveIndex([{ percentile: 50 }, { percentile: 50 }])).toBe(0);
  });

  it("meanRmse shrinks with more answers on the bundled model and hits 0 at 50", () => {
    expect(meanRmse(bundled, 10)).toBeGreaterThan(meanRmse(bundled, 30));
    expect(meanRmse(bundled, 50)).toBe(0);
  });

  it("formats ordinals and levels", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st",
    ]);
    expect(levelOf(10)).toBe("low");
    expect(levelOf(50)).toBe("middle");
    expect(levelOf(90)).toBe("high");
    expect(clip(7)).toBe(5);
  });
});

describe("checkResponses (response validity)", () => {
  const m = toyModel();
  m.responseStyle = Array.from({ length: 50 }, (_, i) => ({ k: i + 1, meanLo: 2.3, meanHi: 3.95, sdLo: 0.55 }));
  const fill = (k: number, f: (j: number) => number) => {
    const a: Record<number, number> = {};
    m.order.slice(0, k).forEach((idx, j) => (a[idx] = f(j)));
    return a;
  };

  it("flags identical answers as invalid, whatever the value", () => {
    for (const v of [1, 3, 4, 5]) {
      const r = checkResponses(m, fill(20, () => v), 20);
      expect(r).toMatchObject({ status: "invalid", reason: "identical", k: 20, mean: v, sd: 0 });
    }
  });

  it("flags near-constant answers (SD below the training floor) as invalid", () => {
    // nineteen 4s and one 5: sd ≈ 0.218
    const r = checkResponses(m, fill(20, (j) => (j === 7 ? 5 : 4)), 20);
    expect(r.status).toBe("invalid");
    expect(r.reason).toBe("flat");
    expect(r.sd).toBeCloseTo(Math.sqrt(0.0475), 10);
  });

  it("flags strong acquiescence / nay-saying as caution", () => {
    const yes = checkResponses(m, fill(20, (j) => (j % 2 ? 5 : 4)), 20); // mean 4.5, sd 0.5... below 0.55
    expect(yes.status).toBe("invalid");
    const agree = checkResponses(m, fill(20, (j) => [5, 5, 3][j % 3]), 20); // mean ≈ 4.33, sd ≈ 0.94
    expect(agree).toMatchObject({ status: "caution", reason: "agree-all" });
    const disagree = checkResponses(m, fill(20, (j) => [1, 1, 3][j % 3]), 20);
    expect(disagree).toMatchObject({ status: "caution", reason: "disagree-all" });
  });

  it("passes a varied, centred answer pattern", () => {
    const r = checkResponses(m, fill(20, (j) => (j % 5) + 1), 20);
    expect(r).toMatchObject({ status: "ok", reason: null });
    expect(r.mean).toBeCloseTo(3, 12);
  });

  it("uses only the first k answers of the order and falls back without a table", () => {
    const a = { ...fill(10, () => 3), [m.order[10]]: 5 };
    expect(checkResponses(m, a, 10).reason).toBe("identical");
    const bare = toyModel();
    expect(checkResponses(bare, fill(10, () => 2), 10).reason).toBe("identical");
    expect(checkResponses(bare, fill(10, (j) => (j % 5) + 1), 10).status).toBe("ok");
    expect(checkResponses(bare, {}, 0)).toMatchObject({ status: "ok", reason: null });
  });

  it("flags all-same answers on the bundled model at every offered length", () => {
    for (const k of [10, 20, 30, 50]) {
      for (const v of [1, 3, 5]) {
        const a: Record<number, number> = {};
        bundled.order.slice(0, k).forEach((idx) => (a[idx] = v));
        expect(checkResponses(bundled, a, k).status).toBe("invalid");
      }
    }
  });
});

describe("distinctiveAgreementAt", () => {
  const m = toyModel();
  m.evaluation.byK = [10, 20, 25].map((k, i) => ({
    k,
    dominantShare: [0.2, 0.2, 0.2, 0.2, 0.2],
    dominantAgreement: 0.7 + i * 0.05,
    distinctiveShare: [0.2, 0.2, 0.2, 0.2, 0.2],
    distinctiveAgreement: 0.55 + i * 0.1,
  }));

  it("uses the largest benchmarked length not above k", () => {
    expect(distinctiveAgreementAt(m, 9)).toBeNull();
    expect(distinctiveAgreementAt(m, 10)).toEqual({ k: 10, agreement: 0.55 });
    expect(distinctiveAgreementAt(m, 22)).toEqual({ k: 20, agreement: 0.65 });
    expect(distinctiveAgreementAt(m, 49)).toEqual({ k: 25, agreement: 0.75 });
    expect(distinctiveAgreementAt(m, 50)).toEqual({ k: 50, agreement: 1 });
    expect(distinctiveAgreementAt(toyModel(), 20)).toBeNull();
  });
});

describe("bundled model contract", () => {
  it("has the shapes promised in SPEC.md", () => {
    expect(bundled.traits.map((t) => t.code)).toEqual(["EXT", "EST", "AGR", "CSN", "OPN"]);
    expect(bundled.items).toHaveLength(50);
    expect([...bundled.order].sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i));
    expect(bundled.stages).toHaveLength(50);
    bundled.stages.forEach((s, i) => {
      expect(s.k).toBe(i + 1);
      s.traits.forEach((t) => expect(t.coef).toHaveLength(i + 1));
    });
    bundled.norms.forEach((n) => expect(n.quantiles).toHaveLength(1001));
  });
});
