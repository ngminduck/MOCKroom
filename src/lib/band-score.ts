import { BAND_MODULE_KEY, QUESTION_TYPE_LABELS } from "@/lib/constants";
import type { IeltsModule, Question, QuestionType, ReviewState, UserAnswer } from "@/lib/types";
import { getQuestionStatus } from "@/lib/scoring";

export interface BandEstimate {
  band: number;
  scaledScore: number;
  isScaled: boolean;
  rawScore: number;
  total: number;
}

/**
 * Official-aligned IELTS Reading raw score (out of 40) to band score thresholds.
 * Evaluated from highest band to lowest.
 */
const ACADEMIC_THRESHOLDS: ReadonlyArray< readonly [number, number] > = [
  [39, 9.0],
  [37, 8.5],
  [35, 8.0],
  [33, 7.5],
  [30, 7.0],
  [27, 6.5],
  [23, 6.0],
  [19, 5.5],
  [15, 5.0],
  [13, 4.5],
  [10, 4.0],
  [8, 3.5],
  [6, 3.0],
  [4, 2.5],
  [1, 2.0],
];

const GENERAL_THRESHOLDS: ReadonlyArray< readonly [number, number] > = [
  [40, 9.0],
  [39, 8.5],
  [37, 8.0],
  [36, 7.5],
  [34, 7.0],
  [32, 6.5],
  [30, 6.0],
  [27, 5.5],
  [23, 5.0],
  [19, 4.5],
  [15, 4.0],
  [12, 3.5],
  [9, 3.0],
  [6, 2.5],
  [1, 2.0],
];

export function rawToBand(rawOutOf40: number, module: IeltsModule): number {
  const clamped = Math.max(0, Math.min(40, Math.round(rawOutOf40)));
  if (clamped === 0) return 0;
  const table = module === "academic" ? ACADEMIC_THRESHOLDS : GENERAL_THRESHOLDS;
  for (const [minScore, band] of table) {
    if (clamped >= minScore) return band;
  }
  return 1.0;
}

export function estimateBandScore(
  rawScore: number,
  total: number,
  module: IeltsModule,
): BandEstimate {
  if (total <= 0) {
    return { band: 0, scaledScore: 0, isScaled: false, rawScore: 0, total: 0 };
  }
  const safeRaw = Math.max(0, Math.min(rawScore, total));
  const isScaled = total !== 40;
  const scaledScore = isScaled ? Math.round((safeRaw / total) * 40) : safeRaw;
  const band = rawToBand(scaledScore, module);
  return {
    band,
    scaledScore,
    isScaled,
    rawScore: safeRaw,
    total,
  };
}

export function formatBand(band: number): string {
  if (band <= 0) return "—";
  return Number.isInteger(band) ? `${band}.0` : band.toFixed(1);
}

export interface TypeBreakdownItem {
  type: QuestionType;
  label: string;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  ungraded: number;
  accuracy: number;
}

export function computeTypeBreakdown(
  questions: Question[],
  answers: Record<number, UserAnswer>,
  review: ReviewState,
  autoGraded: boolean,
): TypeBreakdownItem[] {
  const map = new Map<QuestionType, TypeBreakdownItem>();

  for (const question of questions) {
    let bucket = map.get(question.type);
    if (!bucket) {
      bucket = {
        type: question.type,
        label: QUESTION_TYPE_LABELS[question.type],
        total: 0,
        correct: 0,
        incorrect: 0,
        unanswered: 0,
        ungraded: 0,
        accuracy: 0,
      };
      map.set(question.type, bucket);
    }

    bucket.total += 1;
    const status = getQuestionStatus(question, answers[question.number], review, autoGraded);
    bucket[status] += 1;
  }

  const items = Array.from(map.values()).map((item) => {
    const graded = item.correct + item.incorrect + item.unanswered;
    const denominator = autoGraded ? item.total : graded > 0 ? graded : item.total;
    return {
      ...item,
      accuracy: denominator > 0 ? Math.round((item.correct / denominator) * 100) : 0,
    };
  });

  // Sort weakest first so learners immediately see which question types to drill.
  return items.sort((a, b) => a.accuracy - b.accuracy || b.total - a.total);
}

export function loadBandModule(): IeltsModule {
  if (typeof window === "undefined") return "academic";
  try {
    const value = window.localStorage.getItem(BAND_MODULE_KEY);
    return value === "general" ? "general" : "academic";
  } catch {
    return "academic";
  }
}

export function saveBandModule(module: IeltsModule) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BAND_MODULE_KEY, module);
  } catch {
    // Ignore storage access errors.
  }
}
