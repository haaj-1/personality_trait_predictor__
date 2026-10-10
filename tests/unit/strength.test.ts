import { describe, expect, it } from "vitest";
import { model } from "@/lib/bundled";
import { predict, strengthOf, type Answers } from "@/lib/model";

/** Deterministic pseudo-random answers (LCG), so the sweep is reproducible. */
function randomAnswers(seed: number, extreme: boolean): Answers {
  let x = seed >>> 0;
  const next = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const a: Record<number, number> = {};
  for (let i = 0; i < 50; i++) a[i] = extreme ? (next() < 0.5 ? 1 : 5) : 1 + Math.floor(next() * 5);
  return a;
}

describe("strengthOf (wording judged on the point and the cautious end of the band)", () => {
  it("uses the cautious end of the band", () => {
    expect(strengthOf(95, [88, 99])).toBe("Strongly");
    expect(strengthOf(95, [80, 99])).toBe("Strongly");
    expect(strengthOf(95, [78, 99])).toBe("Clearly");
    expect(strengthOf(95, [60, 99])).toBe("Leaning");
    expect(strengthOf(84, [82, 90])).toBe("Clearly");
    expect(strengthOf(3, [0, 12])).toBe("Strongly");
    expect(strengthOf(3, [0, 25])).toBe("Clearly");
    expect(strengthOf(1, [0, 40])).toBe("Leaning");
  });

  it("reduces to the point percentile when the band is a point (exact scoring)", () => {
    expect(strengthOf(85, [85, 85])).toBe("Strongly");
    expect(strengthOf(84, [84, 84])).toBe("Clearly");
    expect(strengthOf(70, [70, 70])).toBe("Clearly");
    expect(strengthOf(69, [69, 69])).toBe("Leaning");
    expect(strengthOf(15, [15, 15])).toBe("Strongly");
    expect(strengthOf(16, [16, 16])).toBe("Clearly");
    expect(strengthOf(31, [31, 31])).toBe("Leaning");
    expect(strengthOf(30, [30, 30])).toBe("Clearly");
    expect(strengthOf(50, [50, 50])).toBe("Leaning");
  });

  it("is order-insensitive in the band and never stronger than the point allows", () => {
    expect(strengthOf(90, [99, 86])).toBe("Strongly");
    expect(strengthOf(60, [90, 95])).toBe("Leaning");
  });

  it("at 10 answers, never says Strongly unless the band's cautious end is beyond the 20th / 80th percentile", () => {
    let strongly = 0;
    let pointWouldSayStrongly = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const p = predict(model, randomAnswers(seed, seed % 2 === 0), 10);
      for (const t of p.traits) {
        const s = strengthOf(t.percentile, t.percentileBand);
        const [lo, hi] = t.percentileBand;
        if (s === "Strongly") {
          strongly++;
          expect(t.percentile >= 50 ? lo >= 80 && t.percentile >= 85 : hi <= 20 && t.percentile <= 15).toBe(true);
        }
        // The point estimate alone would often say Strongly; the band must be the deciding factor.
        if (Math.abs(t.percentile - 50) >= 35) pointWouldSayStrongly++;
      }
    }
    // The sweep reaches extreme point estimates, and the band rule is stricter than the point rule.
    expect(pointWouldSayStrongly).toBeGreaterThan(100);
    expect(strongly).toBeLessThan(pointWouldSayStrongly);
  });
});
