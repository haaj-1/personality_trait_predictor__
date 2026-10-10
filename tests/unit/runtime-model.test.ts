import { describe, expect, it } from "vitest";
import { model } from "@/lib/bundled";
import { meanR2, meanRmse } from "@/lib/model";
import { runtimeModel } from "@/lib/runtime-model";

describe("model.runtime.json (the slim model used on /test)", () => {
  it("is in sync with model.json (run `node scripts/make-runtime-model.mjs` if this fails)", () => {
    expect(runtimeModel.version).toBe(model.version);
    expect(runtimeModel.order).toEqual(model.order);
    expect(runtimeModel.items.map((i) => [i.index, i.id, i.text, i.trait, i.keyed])).toEqual(
      model.items.map((i) => [i.index, i.id, i.text, i.trait, i.keyed]),
    );
    for (let k = 0; k <= 50; k++) {
      expect(meanRmse(runtimeModel, k)).toBe(meanRmse(model, k));
      expect(meanR2(runtimeModel, k)).toBe(meanR2(model, k));
    }
  });

  it("leaves out the heavy parts", () => {
    expect(JSON.stringify(runtimeModel).length).toBeLessThan(JSON.stringify(model).length / 5);
    expect("quantiles" in runtimeModel.norms[0]).toBe(false);
    expect("coef" in runtimeModel.stages[0].traits[0]).toBe(false);
  });
});
