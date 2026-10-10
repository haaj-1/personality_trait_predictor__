/**
 * Parity with the Python reference implementation (SPEC: scores within 1e-6,
 * percentiles within 1e-4). Reads ml/artifacts/parity_cases.json and the
 * matching ml/artifacts/model.json; skipped with a message until they exist.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { predict, strengthOf, type ModelJSON } from "@/lib/model";

const dir = join(__dirname, "..", "..", "ml", "artifacts");
const casesPath = join(dir, "parity_cases.json");
const modelPath = join(dir, "model.json");
const ready = existsSync(casesPath) && existsSync(modelPath);

type Case = {
  k: number;
  answers: Record<string, number>;
  scores: number[];
  percentiles: number[];
  /** v2.2+: percentile band and wording per trait. */
  percentileBands?: [number, number][];
  strengths?: string[];
};

if (!ready) {
  console.warn(
    `[parity] SKIPPED: ${existsSync(casesPath) ? modelPath : casesPath} not found. ` +
      "Run the ML pipeline to produce ml/artifacts/, then re-run the tests.",
  );
}

describe.skipIf(!ready)("parity with ml/artifacts/parity_cases.json", () => {
  const model = ready ? (JSON.parse(readFileSync(modelPath, "utf8")) as ModelJSON) : null;
  const raw = ready ? JSON.parse(readFileSync(casesPath, "utf8")) : [];
  const cases: Case[] = Array.isArray(raw) ? raw : raw.cases;

  it("has cases", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  // Percentiles may be stored on a 0-1 or 0-100 scale; detect it.
  const all = cases.flatMap((c) => c.percentiles);
  const scale = all.length && all.every((p) => p <= 1 + 1e-9) ? 0.01 : 1;

  it.each(cases.map((c, i) => [i, c] as const))("case %i", (_, c) => {
    const answers: Record<number, number> = {};
    for (const [key, v] of Object.entries(c.answers)) answers[Number(key)] = v;
    const p = predict(model!, answers, c.k);
    p.traits.forEach((t, j) => {
      expect(Math.abs(t.score - c.scores[j])).toBeLessThanOrEqual(1e-6);
      expect(Math.abs(t.percentile * scale - c.percentiles[j])).toBeLessThanOrEqual(1e-4);
      if (c.percentileBands) {
        expect(Math.abs(t.percentileBand[0] - c.percentileBands[j][0])).toBeLessThanOrEqual(1e-4);
        expect(Math.abs(t.percentileBand[1] - c.percentileBands[j][1])).toBeLessThanOrEqual(1e-4);
      }
      if (c.strengths) expect(strengthOf(t.percentile, t.percentileBand)).toBe(c.strengths[j]);
    });
  });
});
