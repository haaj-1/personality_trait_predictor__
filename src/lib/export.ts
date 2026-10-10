import type { ModelJSON, Prediction, Answers } from "./model";

const ANSWER_LABELS = ["", "Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"];

export function resultsToJSON(model: ModelJSON, prediction: Prediction, answers: Answers): string {
  const prefix = model.order.slice(0, prediction.k);
  return JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      modelVersion: model.version,
      questionsAnswered: prediction.k,
      traits: prediction.traits.map((t) => ({
        trait: t.name,
        code: t.code,
        score: round(t.score, 3),
        percentile: round(t.percentile, 1),
        percentileBand: t.percentileBand.map((x) => round(x, 1)),
        rmse: round(t.rmse, 3),
        topContributions: t.contributions.slice(0, 5).map((c) => ({
          item: model.items[c.itemIndex].id,
          question: c.text,
          answer: c.answer,
          effect: round(c.value, 3),
        })),
      })),
      answers: prefix.map((i) => ({
        item: model.items[i].id,
        question: model.items[i].text,
        answer: answers[i],
        label: ANSWER_LABELS[answers[i]],
      })),
    },
    null,
    2,
  );
}

export function resultsToCSV(model: ModelJSON, prediction: Prediction, answers: Answers): string {
  const rows: (string | number)[][] = [
    ["section", "trait_or_item", "question", "score_or_answer", "percentile", "band_low", "band_high"],
  ];
  for (const t of prediction.traits) {
    rows.push([
      "trait",
      t.name,
      "",
      round(t.score, 3),
      round(t.percentile, 1),
      round(t.percentileBand[0], 1),
      round(t.percentileBand[1], 1),
    ]);
  }
  for (const i of model.order.slice(0, prediction.k)) {
    rows.push(["answer", model.items[i].id, model.items[i].text, answers[i], "", "", ""]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function round(x: number, d: number): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

export { ANSWER_LABELS };
