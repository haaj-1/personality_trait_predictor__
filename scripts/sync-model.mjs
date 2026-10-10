#!/usr/bin/env node
/**
 * Copies the trained artifact ml/artifacts/model.json -> src/data/model.json
 * after a structural check against the contract in SPEC.md.
 */
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeRuntimeModel } from "./make-runtime-model.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "ml", "artifacts", "model.json");
const dst = join(root, "src", "data", "model.json");

if (!existsSync(src)) {
  console.error(`No artifact at ${src}. Run the ML pipeline first (see ml/).`);
  process.exit(1);
}

const m = JSON.parse(readFileSync(src, "utf8"));
const problems = [];
const check = (cond, msg) => cond || problems.push(msg);

check(typeof m.version === "string", "version must be a string");
check(Array.isArray(m.traits) && m.traits.length === 5, "traits must have 5 entries");
check(
  m.traits?.map((t) => t.code).join() === "EXT,EST,AGR,CSN,OPN",
  "trait order must be EXT, EST, AGR, CSN, OPN",
);
check(Array.isArray(m.items) && m.items.length === 50, "items must have 50 entries");
check(
  Array.isArray(m.order) && m.order.length === 50 && new Set(m.order).size === 50,
  "order must be a permutation of 0..49",
);
check(Array.isArray(m.stages) && m.stages.length === 50, "stages must have 50 entries");
m.stages?.forEach((s, i) => {
  check(s.k === i + 1, `stages[${i}].k must be ${i + 1}`);
  check(s.traits?.length === 5, `stages[${i}] must have 5 traits`);
  s.traits?.forEach((t, j) =>
    check(t.coef?.length === s.k, `stages[${i}].traits[${j}].coef must have length ${s.k}`),
  );
});
check(Array.isArray(m.norms) && m.norms.length === 5, "norms must have 5 entries");
m.norms?.forEach((n, i) =>
  check(n.quantiles?.length === 1001, `norms[${i}].quantiles must have 1001 values`),
);
check(m.evaluation && Array.isArray(m.evaluation.ks), "evaluation.ks missing");
if (m.responseStyle !== undefined) {
  check(
    Array.isArray(m.responseStyle) && m.responseStyle.length === 50 && m.responseStyle.every((e, i) => e.k === i + 1),
    "responseStyle (optional) must have 50 entries, k = 1..50",
  );
}

if (problems.length) {
  console.error("model.json does not match the contract:\n - " + problems.join("\n - "));
  process.exit(1);
}

copyFileSync(src, dst);
writeRuntimeModel();
console.log(`Synced model ${m.version} (trained ${m.trainedAt}) -> src/data/model.json`);
