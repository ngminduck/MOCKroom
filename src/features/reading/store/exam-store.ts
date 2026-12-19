import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  CUSTOM_DURATION_MAX_MINUTES,
  CUSTOM_DURATION_MIN_MINUTES,
  PASSAGE_SECONDS,
} from "@/lib/constants";
import type {
  ExamResult,
  ParsedTest,
  PassageAnnotation,
  ReviewState,
  SelfGrade,
  TimerMode,
  UserAnswer,
} from "@/lib/types";
import { clamp, uid } from "@/lib/utils";
import { computeResult, isAutoGradable } from "@/lib/scoring";
import {
  clearActiveSessionTest,
  loadActiveSessionTest,
  saveActiveSessionTest,
} from "@/features/reading/history/db";

export interface BeginTestOptions {
  timerMode?: TimerMode;
  customDurationMinutes?: number | null;
}

export interface ExamState {
  hydrated: boolean;
  test: ParsedTest | null;
  selectedPassageIds: string[];
  answers: Record<number, UserAnswer>;
  flaggedQuestions: Record<number, boolean>;
  annotations: Record<string, PassageAnnotation>;
  attemptId: string | null;
  startedAt: number | null;
  examConfirmed: boolean;
  timerMode: TimerMode;
  customDurationMinutes: number | null;
  durationSeconds: number;
  isPaused: boolean;
  accumulatedElapsedSeconds: number;
  submittedAt: number | null;
  autoGraded: boolean;
  score: number;
  timeSpentSeconds: number;
  review: ReviewState;
  beginTest: (
    test: ParsedTest,
    selectedPassageIds: string[],
    options?: BeginTestOptions,
  ) => void;
  setTimerConfig: (mode: TimerMode, customDurationMinutes?: number | null) => void;
  confirmExamStart: () => void;
  togglePause: () => void;
  setAnswer: (number: number, answer: UserAnswer) => void;
  toggleFlag: (number: number) => void;
  savePassageAnnotation: (passageId: string, annotation: PassageAnnotation) => void;
  submit: (timeSpentSeconds?: number) => ExamResult | null;
  setSelfGrade: (number: number, grade: SelfGrade) => void;
  setExplanation: (number: number, explanation: string) => void;
  reset: () => void;
  setHydrated: (hydrated: boolean) => void;
  restoreSessionFromDb: () => Promise<void>;
}

const emptyReview = (): ReviewState => ({
  grades: {},
  explanations: {},
  updatedAt: Date.now(),
});

const SESSION_STORAGE_WRITE_DELAY = 250;
const SESSION_KEY = "ielts-reading-session";
const SESSION_TEST_KEY = "ielts-reading-session-test";

function computeDurationSeconds(
  passageCount: number,
  timerMode: TimerMode,
  customDurationMinutes: number | null,
) {
  if (timerMode === "untimed") return 0;
  if (timerMode === "custom") {
    const mins = clamp(
      Math.round(customDurationMinutes ?? passageCount * 20),
      CUSTOM_DURATION_MIN_MINUTES,
      CUSTOM_DURATION_MAX_MINUTES,
    );
    return mins * 60;
  }
  return passageCount * PASSAGE_SECONDS;
}

function hasIndexedDb() {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function readStoredTest(): ParsedTest | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_TEST_KEY);
    return raw ? (JSON.parse(raw) as ParsedTest) : null;
  } catch {
    return null;
  }
}

function writeStoredTest(test: ParsedTest | null) {
  if (typeof window === "undefined") return;
  try {
    if (test) {
      // Drop the previous test first so a failed write cannot leave it paired with new progress.
      window.sessionStorage.removeItem(SESSION_TEST_KEY);
      window.sessionStorage.setItem(SESSION_TEST_KEY, JSON.stringify(test));
    } else {
      window.sessionStorage.removeItem(SESSION_TEST_KEY);
    }
  } catch {
    try {
      window.sessionStorage.removeItem(SESSION_TEST_KEY);
    } catch {
      // Ignore storage access errors.
    }
    if (!hasIndexedDb()) {
      console.warn(
        "Unable to save the parsed test in session storage; progress may be lost on refresh.",
      );
    }
  }

  if (hasIndexedDb()) {
    const op = test ? saveActiveSessionTest(test) : clearActiveSessionTest();
    op.catch(() => undefined);
  }
}

function readRawPersistedSession(): Partial<ExamState> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state?: Partial<ExamState> };
    return parsed?.state ?? null;
  } catch {
    return null;
  }
}

function createDebouncedSessionStorage(): StateStorage {
  const pending = new Map<string, string>();
  let timer: number | null = null;

  const flush = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (pending.size === 0) return;

    for (const [key, value] of pending) {
      try {
        window.sessionStorage.setItem(key, value);
      } catch {
        console.warn("Unable to save exam progress in session storage; refresh may lose progress.");
      }
    }
    pending.clear();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }

  return {
    getItem: (name) => {
      const queued = pending.get(name);
      if (queued !== undefined) return queued;
      try {
        return window.sessionStorage.getItem(name);
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      pending.set(name, value);
      if (timer === null) {
        timer = window.setTimeout(flush, SESSION_STORAGE_WRITE_DELAY);
      }
    },
    removeItem: (name) => {
      pending.delete(name);
      try {
        window.sessionStorage.removeItem(name);
      } catch {
        // Ignore storage access errors.
      }
    },
  };
}

const debouncedSessionStorage = createDebouncedSessionStorage();

const memoryStorage: Storage = (() => {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
})();

function getCurrentElapsedSeconds(state: ExamState, now = Date.now()): number {
  const runningDelta =
    state.startedAt && !state.isPaused ? Math.max(0, Math.floor((now - state.startedAt) / 1000)) : 0;
  return state.accumulatedElapsedSeconds + runningDelta;
}

export const useExamStore = create<ExamState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      test: null,
      selectedPassageIds: [],
      answers: {},
      flaggedQuestions: {},
      annotations: {},
      attemptId: null,
      startedAt: null,
      examConfirmed: false,
      timerMode: "timed",
      customDurationMinutes: null,
      durationSeconds: 0,
      isPaused: false,
      accumulatedElapsedSeconds: 0,
      submittedAt: null,
      autoGraded: false,
      score: 0,
      timeSpentSeconds: 0,
      review: emptyReview(),

      beginTest: (test, selectedPassageIds, options) => {
        const timerMode: TimerMode = options?.timerMode ?? "timed";
        const customDurationMinutes =
          timerMode === "custom"
            ? clamp(
                Math.round(options?.customDurationMinutes ?? selectedPassageIds.length * 20),
                CUSTOM_DURATION_MIN_MINUTES,
                CUSTOM_DURATION_MAX_MINUTES,
              )
            : null;
        const durationSeconds = computeDurationSeconds(
          selectedPassageIds.length,
          timerMode,
          customDurationMinutes,
        );

        const annotations: Record<string, PassageAnnotation> = {};
        test.passages.forEach((passage) => {
          annotations[passage.id] = {
            html: passage.html,
            notes: [],
          };
        });

        set({
          test,
          selectedPassageIds,
          answers: {},
          flaggedQuestions: {},
          annotations,
          attemptId: uid("attempt"),
          startedAt: null,
          examConfirmed: false,
          timerMode,
          customDurationMinutes,
          durationSeconds,
          isPaused: false,
          accumulatedElapsedSeconds: 0,
          submittedAt: null,
          autoGraded: false,
          score: 0,
          timeSpentSeconds: 0,
          review: emptyReview(),
        });
        writeStoredTest(test);
      },

      setTimerConfig: (timerMode, customDurationMinutes) => {
        const state = get();
        if (state.examConfirmed || state.startedAt) return;
        const normalizedCustom =
          timerMode === "custom"
            ? clamp(
                Math.round(
                  customDurationMinutes ??
                    state.customDurationMinutes ??
                    Math.max(1, state.selectedPassageIds.length) * 20,
                ),
                CUSTOM_DURATION_MIN_MINUTES,
                CUSTOM_DURATION_MAX_MINUTES,
              )
            : null;
        set({
          timerMode,
          customDurationMinutes: normalizedCustom,
          durationSeconds: computeDurationSeconds(
            state.selectedPassageIds.length,
            timerMode,
            normalizedCustom,
          ),
        });
      },

      confirmExamStart: () => {
        const state = get();
        if (!state.test) return;
        set({
          examConfirmed: true,
          isPaused: false,
          startedAt: state.startedAt ?? Date.now(),
        });
      },

      togglePause: () => {
        const state = get();
        if (!state.test || !state.examConfirmed || state.submittedAt) return;
        if (state.timerMode === "timed") return;
        const now = Date.now();
        if (state.isPaused) {
          set({ isPaused: false, startedAt: now });
        } else {
          set({
            isPaused: true,
            accumulatedElapsedSeconds: getCurrentElapsedSeconds(state, now),
            startedAt: null,
          });
        }
      },

      setAnswer: (number, answer) => {
        set((state) => ({
          answers: {
            ...state.answers,
            [number]: answer,
          },
        }));
      },

      toggleFlag: (number) => {
        set((state) => {
          const next = { ...state.flaggedQuestions };
          if (next[number]) {
            delete next[number];
          } else {
            next[number] = true;
          }
          return { flaggedQuestions: next };
        });
      },

      savePassageAnnotation: (passageId, annotation) => {
        set((state) => ({
          annotations: {
            ...state.annotations,
            [passageId]: annotation,
          },
        }));
      },

      submit: (timeSpentSeconds) => {
        const state = get();
        if (!state.test || !state.attemptId) return null;
        if (state.submittedAt) {
          return computeResult(
            state.test,
            state.selectedPassageIds,
            state.answers,
            state.review,
            state.autoGraded,
          );
        }

        const autoGraded = isAutoGradable(state.test, state.selectedPassageIds);
        const result = computeResult(
          state.test,
          state.selectedPassageIds,
          state.answers,
          state.review,
          autoGraded,
        );
        const elapsed = timeSpentSeconds ?? getCurrentElapsedSeconds(state);
        const finalTimeSpent =
          state.timerMode === "untimed" || state.durationSeconds <= 0
            ? Math.max(0, elapsed)
            : clamp(elapsed, 0, state.durationSeconds);

        set({
          submittedAt: Date.now(),
          isPaused: false,
          autoGraded,
          score: result.score,
          timeSpentSeconds: finalTimeSpent,
          review: emptyReview(),
        });

        return result;
      },

      setSelfGrade: (number, grade) => {
        const state = get();
        if (!state.test) return;
        const review: ReviewState = {
          ...state.review,
          grades: {
            ...state.review.grades,
            [number]: grade,
          },
          updatedAt: Date.now(),
        };
        const result = computeResult(
          state.test,
          state.selectedPassageIds,
          state.answers,
          review,
          false,
        );
        set({ review, score: result.score });
      },

      setExplanation: (number, explanation) => {
        set((state) => ({
          review: {
            ...state.review,
            explanations: {
              ...state.review.explanations,
              [number]: explanation,
            },
            updatedAt: Date.now(),
          },
        }));
      },

      reset: () => {
        set({
          test: null,
          selectedPassageIds: [],
          answers: {},
          flaggedQuestions: {},
          annotations: {},
          attemptId: null,
          startedAt: null,
          examConfirmed: false,
          timerMode: "timed",
          customDurationMinutes: null,
          durationSeconds: 0,
          isPaused: false,
          accumulatedElapsedSeconds: 0,
          submittedAt: null,
          autoGraded: false,
          score: 0,
          timeSpentSeconds: 0,
          review: emptyReview(),
        });
        writeStoredTest(null);
      },

      setHydrated: (hydrated) => set({ hydrated }),

      restoreSessionFromDb: async () => {
        if (get().test || !hasIndexedDb()) return;
        const persisted = readRawPersistedSession();
        if (!persisted?.attemptId) return;
        try {
          const dbTest = await loadActiveSessionTest();
          if (!dbTest) return;
          set((current) => ({
            ...current,
            ...persisted,
            test: dbTest,
          }));
        } catch {
          // Ignore IndexedDB read errors; empty state remains safe.
        }
      },
    }),
    {
      name: SESSION_KEY,
      version: 2,
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window === "undefined" ? memoryStorage : debouncedSessionStorage,
      ),
      migrate: (persistedState) => {
        const persisted = (persistedState ?? {}) as Partial<ExamState>;
        return {
          ...persisted,
          flaggedQuestions: persisted.flaggedQuestions ?? {},
          timerMode: persisted.timerMode ?? "timed",
          customDurationMinutes: persisted.customDurationMinutes ?? null,
          isPaused: persisted.isPaused ?? false,
          accumulatedElapsedSeconds: persisted.accumulatedElapsedSeconds ?? 0,
        };
      },
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<ExamState>;
        const test = persisted.test ?? readStoredTest();
        if (!test) return currentState;
        if (persisted.test) writeStoredTest(persisted.test);
        return {
          ...currentState,
          ...persisted,
          flaggedQuestions: persisted.flaggedQuestions ?? {},
          timerMode: persisted.timerMode ?? "timed",
          customDurationMinutes: persisted.customDurationMinutes ?? null,
          isPaused: persisted.isPaused ?? false,
          accumulatedElapsedSeconds: persisted.accumulatedElapsedSeconds ?? 0,
          test,
        };
      },
      partialize: (state) => ({
        selectedPassageIds: state.selectedPassageIds,
        answers: state.answers,
        flaggedQuestions: state.flaggedQuestions,
        annotations: state.annotations,
        attemptId: state.attemptId,
        startedAt: state.startedAt,
        examConfirmed: state.examConfirmed,
        timerMode: state.timerMode,
        customDurationMinutes: state.customDurationMinutes,
        durationSeconds: state.durationSeconds,
        isPaused: state.isPaused,
        accumulatedElapsedSeconds: state.accumulatedElapsedSeconds,
        submittedAt: state.submittedAt,
        autoGraded: state.autoGraded,
        score: state.score,
        timeSpentSeconds: state.timeSpentSeconds,
        review: state.review,
      }),
    },
  ),
);
