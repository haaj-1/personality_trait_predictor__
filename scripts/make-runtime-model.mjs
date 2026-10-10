#!/usr/bin/env node
/**
 * Writes src/data/model.runtime.json: the slice of src/data/model.json that the
 * /test page needs while you answer (question order, statement text, per-k
 * error and R²). The full model (coefficients, 1,001-entry quantile tables,
 * evaluation) loads only on /results and /method. Run by sync-model,
 * stub-model and before every build; a unit test checks the two stay in sync.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function runtimeSlice(m) {
  return {
    version: m.version,
    order: m.order,
    items: m.items.map(({ index, id, text, trait, keyed }) => ({ index, id, text, trait, keyed })),
    stages: m.stages.map((s) => ({ k: s.k, traits: s.traits.map(({ rmse, r2 }) => ({ rmse, r2 })) })),
    norms: m.norms.map(({ sd }) => ({ sd })),
  };
}

export function writeRuntimeModel() {
  const src = join(root, "src", "data", "model.json");
  const dst = join(root, "src", "data", "model.runtime.json");
  const m = JSON.parse(readFileSync(src, "utf8"));
  writeFileSync(dst, JSON.stringify(runtimeSlice(m)) + "\n");
  return dst;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dst = writeRuntimeModel();
  console.log(`Wrote ${dst.slice(root.length + 1)}`);
}
