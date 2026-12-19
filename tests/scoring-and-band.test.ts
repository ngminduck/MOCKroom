import { describe, expect, it } from "vitest";
import { isQuestionCorrect } from "@/lib/scoring";
import {
  computeTypeBreakdown,
  estimateBandScore,
  formatBand,
  rawToBand,
} from "@/lib/band-score";
import { createBackupEnvelope, parseBackupEnvelope } from "@/lib/backup";
import type { AttemptRecord, Question } from "@/lib/types";

function makeQuestion(overrides: Partial<Question>): Question {
  return {
    id: overrides.id ?? "q1",
    number: overrides.number ?? 1,
    type: overrides.type ?? "sentence_completion",
    prompt: overrides.prompt ?? "Sample prompt",
    options: overrides.options ?? [],
    answer: overrides.answer ?? [],
    answerMode: overrides.answerMode ?? "any",
    groupId: overrides.groupId ?? "g1",
    ...overrides,
  };
}

describe("flexible completion scoring", () => {
  it("matches UK and US spelling variants automatically", () => {
    const q = makeQuestion({ answer: ["colour"] });
    expect(isQuestionCorrect(q, "color")).toBe(true);
    expect(isQuestionCorrect(q, "COLOUR")).toBe(true);

    const q2 = makeQuestion({ answer: ["organization"] });
    expect(isQuestionCorrect(q2, "organisation")).toBe(true);

    const q3 = makeQuestion({ answer: ["travelled"] });
    expect(isQuestionCorrect(q3, "traveled")).toBe(true);
  });

  it("expands optional parenthetical words and slash alternatives", () => {
    const q = makeQuestion({ answer: ["(the) wooden bridge"] });
    expect(isQuestionCorrect(q, "wooden bridge")).toBe(true);
    expect(isQuestionCorrect(q, "the wooden bridge")).toBe(true);

    const q2 = makeQuestion({ answer: ["10 (years)"] });
    expect(isQuestionCorrect(q2, "10")).toBe(true);
    expect(isQuestionCorrect(q2, "10 years")).toBe(true);
    expect(isQuestionCorrect(q2, "ten years")).toBe(true);

    const q3 = makeQuestion({ answer: ["(a/an) old river"] });
    expect(isQuestionCorrect(q3, "old river")).toBe(true);
    expect(isQuestionCorrect(q3, "an old river")).toBe(true);
  });

  it("normalizes standalone and compound number words and ordinals", () => {
    const q = makeQuestion({ answer: ["21 days"] });
    expect(isQuestionCorrect(q, "twenty-one days")).toBe(true);
    expect(isQuestionCorrect(q, "twenty one days")).toBe(true);

    const q2 = makeQuestion({ answer: ["first place"] });
    expect(isQuestionCorrect(q2, "1st place")).toBe(true);
  });

  it("scores multiple_choice_multi regardless of selection order", () => {
    const q = makeQuestion({
      type: "multiple_choice_multi",
      answer: ["A", "C"],
      answerMode: "all",
    });
    expect(isQuestionCorrect(q, ["C", "A"])).toBe(true);
    expect(isQuestionCorrect(q, ["a", "c"])).toBe(true);
    expect(isQuestionCorrect(q, ["A", "B"])).toBe(false);
    expect(isQuestionCorrect(q, ["A"])).toBe(false);
  });
});

describe("band score estimation and breakdown", () => {
  it("maps official Academic and General Training thresholds", () => {
    expect(rawToBand(40, "academic")).toBe(9.0);
    expect(rawToBand(30, "academic")).toBe(7.0);
    expect(rawToBand(23, "academic")).toBe(6.0);
    expect(rawToBand(0, "academic")).toBe(0);

    expect(rawToBand(40, "general")).toBe(9.0);
    expect(rawToBand(39, "general")).toBe(8.5);
    expect(rawToBand(30, "general")).toBe(6.0);
    expect(rawToBand(34, "general")).toBe(7.0);
  });

  it("scales partial tests proportionally and formats bands", () => {
    const partial = estimateBandScore(10, 13, "academic");
    expect(partial.isScaled).toBe(true);
    expect(partial.scaledScore).toBe(Math.round((10 / 13) * 40));
    expect(partial.band).toBe(7.0);

    const full = estimateBandScore(35, 40, "academic");
    expect(full.isScaled).toBe(false);
    expect(formatBand(full.band)).toBe("8.0");
    expect(formatBand(0)).toBe("—");
  });

  it("sorts question type breakdown weakest first", () => {
    const questions = [
      makeQuestion({ id: "q1", number: 1, type: "true_false_not_given", answer: ["TRUE"] }),
      makeQuestion({ id: "q2", number: 2, type: "true_false_not_given", answer: ["FALSE"] }),
      makeQuestion({ id: "q3", number: 3, type: "sentence_completion", answer: ["water"] }),
    ];
    const breakdown = computeTypeBreakdown(
      questions,
      { 1: "TRUE", 2: "TRUE", 3: "water" },
      { grades: {}, explanations: {}, updatedAt: 0 },
      true,
    );
    expect(breakdown[0]?.type).toBe("true_false_not_given");
    expect(breakdown[0]?.accuracy).toBe(50);
    expect(breakdown[1]?.type).toBe("sentence_completion");
    expect(breakdown[1]?.accuracy).toBe(100);
  });
});

describe("history JSON backup envelope", () => {
  const validAttempt: AttemptRecord = {
    id: "att-1",
    fileName: "cambridge-18.pdf",
    fileType: "pdf",
    createdAt: 1699999000000,
    submittedAt: 1700000000000,
    durationSeconds: 3600,
    timeSpentSeconds: 1000,
    passageCount: 1,
    totalQuestions: 1,
    answeredCount: 1,
    autoGraded: true,
    score: 1,
    selectedPassageIds: ["p1"],
    answers: { 1: "TRUE" },
    annotations: {},
    review: { grades: {}, explanations: {}, updatedAt: 1700000000000 },
    test: {
      id: "t1",
      fileName: "cambridge-18.pdf",
      fileType: "pdf",
      parsedAt: 1699998000000,
      totalQuestions: 1,
      passages: [],
      warnings: [],
      answerKeyFound: true,
      completeAnswerKey: true,
    },
  };

  it("round-trips valid envelopes", () => {
    const envelope = createBackupEnvelope([validAttempt]);
    const parsed = parseBackupEnvelope(JSON.stringify(envelope));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.envelope.app).toBe("mock-room");
      expect(parsed.envelope.attempts).toHaveLength(1);
      expect(parsed.envelope.attempts[0]?.id).toBe("att-1");
    }
  });

  it("rejects malformed JSON and invalid envelopes", () => {
    expect(parseBackupEnvelope("{bad json").ok).toBe(false);
    expect(parseBackupEnvelope(JSON.stringify({ app: "other", version: 1, attempts: [] })).ok).toBe(
      false,
    );
    expect(
      parseBackupEnvelope(
        JSON.stringify({ app: "mock-room", version: 1, exportedAt: 1, attempts: [{}] }),
      ).ok,
    ).toBe(false);
  });
});
