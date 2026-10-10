# Rebuild spec (the contract between `ml/` and the web app)

## Why the old app was broken (diagnosed)

1. **Scale mismatch.** The StandardScaler and the imputation means were fit on *centred* item data (means ≈ -0.6..1.1). The Streamlit app fed raw 1-5 Likert answers into it, so every input lands far outside the training range. Answers of 2, 3, 4 and 5 for every item give byte-identical predictions (≈1.95-1.99 for every trait).
2. **Saturated outputs plus a cross-trait softmax.** The app picked the "dominant" trait with a temperature-0.15 softmax *across* the five raw outputs. Agreeableness has the highest saturated output, so it wins almost every time.
3. **Wrong direction.** A textbook extravert profile (all E+ items at 5, all E- items at 1) got the *lowest* extraversion score.
4. **Conceptually wrong output.** Big Five traits are independent dimensions. A softmax "share" across them is meaningless. Each trait has to be reported on its own scale, as a percentile against a population norm.

## New design

### Data

Use the Open Psychometrics IPIP-FFM dataset (`data-final.csv`, about 1M rows, tab-separated). Columns `EXT1..EXT10, EST1..EST10, AGR1..AGR10, CSN1..CSN10, OPN1..OPN10` hold 1-5 answers, with 0 meaning missing. Other columns include `IPC`, `testelapse` and `country`.

The pipeline should take `--data PATH` and download from https://openpsychometrics.org/_rawdata/IPIP-FFM-data-8Nov2018.zip if it is absent. Never commit the data.

The question text and order in `data/questions.py` match the column order exactly: index 0 = EXT1, ... 49 = OPN10.

The trait order everywhere is **`extraversion, neuroticism, agreeableness, conscientiousness, openness`** (codes `EXT, EST, AGR, CSN, OPN`). EST items are keyed toward Neuroticism.

Cleaning:

- Keep `IPC == 1`.
- Drop rows with any 0 or NaN item.
- Drop straight-liners (all 50 items identical).
- Drop implausibly fast completions. Use `testelapse` in seconds: keep 50 ≤ t ≤ 3600, or justify a different bound.
- Report the counts removed at each step.

### Ground truth (standard IPIP scoring)

Trait score = mean of the 10 keyed items, on a 1-5 scale. A reverse-keyed item contributes `6 - x`.

Keys (+ = forward, - = reverse), items 1..10:

| Trait | Items 1..10 |
|---|---|
| EXT | + - + - + - + - + - |
| EST (Neuroticism) | + - + - + + + + + + |
| AGR | - + - + - + - + + + |
| CSN | + - + - + - + - + + |
| OPN | + - + - + - + + + + |

### The ML problem

Predict all 5 full-scale (50-item) trait scores from a **short form**: the first k items of a learned question order. This is genuinely useful (a shorter test with known accuracy), and it is what the old app tried to do.

- **Question order:** greedy forward selection on the training split. At each step, add the item that most increases the mean R² across the 5 traits of a linear model predicting the full-scale scores from the selected items.
  - Under a linear-Gaussian model, the posterior variance after asking item set S does not depend on the answer values. So a fixed greedy order is also the optimal adaptive policy. Document this.
- **One model per prefix length k = 1..50.** At k=50, scoring is exact; use the scoring formula directly, with rmse 0.
- **Benchmark on a held-out test split** (random, stratified is not needed, ≥100k rows), at k ∈ {10, 15, 20, 25, 30, 40}:
  - (a) ridge or OLS on the prefix,
  - (b) CatBoost or LightGBM on the prefix,
  - (c) a small MLP if time allows,
  - (d) a naive baseline: prorated scoring of only the answered items for each trait, with fallback to the population mean for traits with no answered items.
  - Report R², RMSE, MAE and Pearson r per trait.
- **Ship the linear model in the browser** unless a nonlinear model beats it by > 0.01 mean R² at k=25. In that case, say so in the report and still ship the linear model, with the gap documented. Linear weights are tiny, exact to explain, and run client-side with no server. If the gap is huge, flag it in `ml/reports/evaluation.md` under "Decision needed".
- **Uncertainty:** per k and trait, the residual SD on the test split (`rmse`), shown as a band.
- **Percentiles:** norm on the full-scale true scores of the training split. Store 1001 quantiles per trait, as a CDF lookup table.
- **Bias check (required):** across test respondents at k=25, report how often each trait is the "most distinctive" (highest percentile). It should be roughly uniform: each 15-25%. Also report the confusion between the k=25 top trait and the full-scale top trait. The old app gave Agreeableness about 100% of the time.

### Artifact contract: `ml/artifacts/model.json`

The web app copies it to `src/data/model.json` with `npm run sync-model`.

```ts
type ModelJSON = {
  version: string;                 // e.g. "2.0.0"
  trainedAt: string;               // ISO date
  dataset: { name: string; url: string; nRaw: number; nClean: number; nTrain: number; nTest: number };
  traits: { key: "extraversion"|"neuroticism"|"agreeableness"|"conscientiousness"|"openness"; code: "EXT"|"EST"|"AGR"|"CSN"|"OPN"; name: string }[]; // fixed order above
  items: { index: number; id: string; text: string; trait: number /*0-4*/; keyed: 1 | -1; mean: number /*train mean, 1-5*/ }[]; // 50, index order
  order: number[];                 // 50 item indices, greedy question order
  stages: {                        // length 50; stages[k-1] is the model after the first k items of `order`
    k: number;
    traits: { intercept: number; coef: number[] /*length k, aligned with order.slice(0,k), on raw 1-5 answers*/; rmse: number; r2: number }[]; // 5
  }[];
  norms: { mean: number; sd: number; quantiles: number[] /*1001 values, q=0..1 step 0.001, of full-scale score*/ }[]; // 5
  evaluation: {                    // shown on the /method page
    ks: number[];
    linear: { k: number; r2: number[]; rmse: number[] }[];
    nonlinear?: { name: string; k: number; r2: number[]; rmse: number[] }[];
    baseline: { k: number; r2: number[]; rmse: number[] }[];
    dominantShare: number[];       // share of test respondents whose top trait at k=25 is trait i
    dominantAgreement: number;     // share where top trait at k=25 matches full-scale top trait
    legacyDominantShare?: number[];// same stat for the old Streamlit pipeline, if reproducible
  };
};
```

Prediction for prefix length k:

- `score_t = intercept_t + Σ coef_t[j] * answer[order[j]]`, clipped to [1, 5].
- Percentile = CDF lookup in `norms[t].quantiles` (linear interpolation).
- Contribution of answer j to trait t (for explanations) = `coef_t[j] * (answer - items[order[j]].mean)`. This is exact for a linear model, and equal to interventional SHAP with independent features.

`ml/artifacts/parity_cases.json` holds about 30 random cases, `{ k, answers: {[itemIndex]: 1-5}, scores: number[5], percentiles: number[5] }`. The TS implementation must match within 1e-6 (scores) and 1e-4 (percentiles).

### Repo layout (final)

- **Repo root = Next.js app** (App Router, TypeScript, Tailwind), deployed on Vercel.
  - `src/lib/model.ts`: inference; it must be pure and unit-tested.
  - `src/data/model.json`
  - `src/data/content.ts`: trait copy.
- **`ml/`:**
  - `ml/requirements.txt`
  - `ml/pipeline.py`: download → clean → order → train → evaluate → export. It must be reproducible with a fixed seed.
  - `ml/tests/` (pytest)
  - `ml/reports/evaluation.md`, plus plots (PNG, optional)
  - `ml/artifacts/`
- **Delete** the Streamlit app (`app/`), old pickles (`model/`, `data/*.pkl`, `data/*.npy`) and Streamlit requirements. Keep the question text, which now lives in model.json and content.
- `.vercelignore` excludes `ml/`.

### Product (web)

- **Length choice:** Quick (k=20, about 3 min), Standard (k=30), or Full (k=50, exact scoring). The user can also "finish early" from k ≥ 10. Results use whatever prefix was answered.
- **Question screens:** one question per screen, a 5-point scale, keyboard 1-5 / ← →, auto-advance, back, progress, and live "precision" feedback (the average rmse shrinking).
- **Results:** for each trait, a percentile on its own spectrum bar, with the uncertainty band and a low/high-pole description.
  - A "most distinctive trait" card, chosen by distance of the percentile from 50, not the raw maximum.
  - A pentagon/radar chart.
  - "What drove this": the top contributions per trait, with the question text.
  - Share link: answers encoded in the URL hash, no server, nothing stored.
  - Download results as JSON/CSV.
  - Retake.
- **`/method`:** an honest model card. Dataset, cleaning counts, scoring, the short-form model, the evaluation table (from `model.json` → `evaluation`), the bias check (old vs new), limitations, and the IPIP public-domain credit.
- **Privacy:** everything runs in the browser. Nothing is sent anywhere, and there is no analytics.
- **Accessibility:** WCAG AA contrast, full keyboard support, `prefers-reduced-motion`, and no horizontal scroll at 375px.
