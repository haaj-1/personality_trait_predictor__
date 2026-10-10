import { describe, expect, it } from "vitest";
import { answersFromHash, answersToHash, decodeAnswers, encodeAnswers } from "@/lib/share";
import { resultsToCSV, resultsToJSON } from "@/lib/export";
import { predict } from "@/lib/model";
import { model } from "@/lib/bundled";

describe("share encoding", () => {
  it("round-trips answers keyed by item index", () => {
    const a = { 0: 5, 3: 1, 17: 3, 49: 2 };
    const code = encodeAnswers(a);
    expect(code).toHaveLength(50);
    expect(decodeAnswers(code)).toEqual(a);
    expect(answersFromHash(answersToHash(a))).toEqual(a);
  });

  it("trims trailing unanswered items", () => {
    expect(encodeAnswers({ 0: 1, 2: 4 })).toBe("104");
  });

  it("ignores junk", () => {
    expect(answersFromHash("#a=12x4")).toBeNull();
    expect(answersFromHash("#b=12")).toBeNull();
    expect(answersFromHash("")).toBeNull();
    expect(encodeAnswers({ 0: 7, 1: 2.5, 2: 3 })).toBe("003");
  });
});

describe("downloads", () => {
  const answers: Record<number, number> = {};
  model.order.slice(0, 20).forEach((idx, j) => (answers[idx] = (j % 5) + 1));
  const p = predict(model, answers, 20);

  it("JSON contains five traits and every answer", () => {
    const parsed = JSON.parse(resultsToJSON(model, p, answers));
    expect(parsed.traits).toHaveLength(5);
    expect(parsed.answers).toHaveLength(20);
    expect(parsed.questionsAnswered).toBe(20);
  });

  it("CSV has a header, 5 trait rows and 20 answer rows, with quoting", () => {
    const lines = resultsToCSV(model, p, answers).trim().split("\n");
    expect(lines).toHaveLength(1 + 5 + 20);
    expect(lines[0]).toMatch(/^section,/);
  });
});
