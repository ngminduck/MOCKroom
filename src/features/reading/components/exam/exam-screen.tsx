"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronsLeftRight,
  Clock3,
  FileText,
  FileWarning,
  Flag,
  Loader2,
  Play,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { Modal } from "@/components/ui/modal";
import {
  CUSTOM_DURATION_MAX_MINUTES,
  CUSTOM_DURATION_MIN_MINUTES,
  EXAM_PREFS_KEY,
} from "@/lib/constants";
import { DEFAULT_EXAM_PREFS, loadExamPrefs, saveExamPrefs } from "@/lib/exam-prefs";
import { getTestQuestions } from "@/lib/parser/parse-reading";
import { countAnswered } from "@/lib/scoring";
import type { ExamDisplayPreferences, TimerMode } from "@/lib/types";
import { clamp, cn, formatClock, formatDuration } from "@/lib/utils";
import { useExamStore } from "@/features/reading/store/exam-store";
import { saveCurrentAttempt } from "@/features/reading/history/save-attempt";
import { useExamTimer } from "@/features/reading/hooks/use-exam-timer";
import { ExamHeader } from "./exam-header";
import { PassagePanel } from "./passage-panel";
import { QuestionPanel } from "./question-panel";
import { QuestionNav } from "./question-nav";
import styles from "./exam.module.css";

const SPLIT_STORAGE_KEY = "ielts-reading-split";
const SPLIT_EVENT = "ielts-split-change";
const PREFS_EVENT = "ielts-exam-prefs-change";
const MIN_SPLIT = 25;
const MAX_SPLIT = 75;

function subscribeSplit(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(SPLIT_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SPLIT_EVENT, callback);
  };
}

function getSplitSnapshot() {
  try {
    const saved = window.sessionStorage.getItem(SPLIT_STORAGE_KEY);
    if (saved) {
      const parsed = Number.parseFloat(saved);
      if (Number.isFinite(parsed)) {
        return clamp(parsed, MIN_SPLIT, MAX_SPLIT);
      }
    }
  } catch {
    // Ignore storage access errors.
  }
  return 50;
}

const getServerSplitSnapshot = () => 50;

let cachedPrefsRaw: string | null = null;
let cachedPrefsSnapshot: ExamDisplayPreferences = DEFAULT_EXAM_PREFS;

function subscribePrefs(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PREFS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PREFS_EVENT, callback);
  };
}

function getPrefsSnapshot(): ExamDisplayPreferences {
  try {
    const raw = window.localStorage.getItem(EXAM_PREFS_KEY);
    if (raw !== cachedPrefsRaw) {
      cachedPrefsRaw = raw;
      cachedPrefsSnapshot = loadExamPrefs();
    }
    return cachedPrefsSnapshot;
  } catch {
    return DEFAULT_EXAM_PREFS;
  }
}

const getServerPrefsSnapshot = () => DEFAULT_EXAM_PREFS;

export function ExamScreen() {
  const router = useRouter();
  const hydrated = useExamStore((state) => state.hydrated);
  const test = useExamStore((state) => state.test);
  const selectedPassageIds = useExamStore((state) => state.selectedPassageIds);
  const answers = useExamStore((state) => state.answers);
  const annotations = useExamStore((state) => state.annotations);
  const flaggedQuestions = useExamStore((state) => state.flaggedQuestions);
  const startedAt = useExamStore((state) => state.startedAt);
  const examConfirmed = useExamStore((state) => state.examConfirmed);
  const durationSeconds = useExamStore((state) => state.durationSeconds);
  const timerMode = useExamStore((state) => state.timerMode);
  const customDurationMinutes = useExamStore((state) => state.customDurationMinutes);
  const isPaused = useExamStore((state) => state.isPaused);
  const accumulatedElapsedSeconds = useExamStore((state) => state.accumulatedElapsedSeconds);
  const submittedAt = useExamStore((state) => state.submittedAt);
  const confirmExamStart = useExamStore((state) => state.confirmExamStart);
  const setTimerConfig = useExamStore((state) => state.setTimerConfig);
  const togglePause = useExamStore((state) => state.togglePause);
  const toggleFlag = useExamStore((state) => state.toggleFlag);
  const setAnswer = useExamStore((state) => state.setAnswer);
  const savePassageAnnotation = useExamStore((state) => state.savePassageAnnotation);

  const [activePassageId, setActivePassageId] = useState("");
  const [activeQuestion, setActiveQuestion] = useState(0);
  const [view, setView] = useState<"passage" | "questions">("questions");
  const [notesOpen, setNotesOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const prefs = useSyncExternalStore(subscribePrefs, getPrefsSnapshot, getServerPrefsSnapshot);
  const storedSplit = useSyncExternalStore(
    subscribeSplit,
    getSplitSnapshot,
    getServerSplitSnapshot,
  );
  const [dragSplit, setDragSplit] = useState<number | null>(null);
  const splitPercent = dragSplit ?? storedSplit;
  const resizing = dragSplit !== null;
  const submittingRef = useRef(false);
  const layoutRef = useRef<HTMLElement>(null);

  const handlePrefsChange = useCallback((next: ExamDisplayPreferences) => {
    saveExamPrefs(next);
    cachedPrefsRaw = JSON.stringify(next);
    cachedPrefsSnapshot = next;
    window.dispatchEvent(new Event(PREFS_EVENT));
  }, []);

  const selectedPassages = useMemo(
    () => test?.passages.filter((passage) => selectedPassageIds.includes(passage.id)) ?? [],
    [test, selectedPassageIds],
  );

  const allQuestions = useMemo(
    () => (test ? getTestQuestions(test, selectedPassageIds) : []),
    [test, selectedPassageIds],
  );

  const answeredCount = countAnswered(allQuestions, answers);
  const flaggedCount = allQuestions.filter((q) => Boolean(flaggedQuestions[q.number])).length;
  const activePassage =
    selectedPassages.find((passage) => passage.id === activePassageId) ?? selectedPassages[0];
  const activeNotesCount =
    activePassage && annotations[activePassage.id] ? annotations[activePassage.id].notes.length : 0;

  const effectiveQuestion = activeQuestion || allQuestions[0]?.number || 0;
  const currentQuestionIndex = allQuestions.findIndex((q) => q.number === effectiveQuestion);
  const canPrev = currentQuestionIndex > 0;
  const canNext = currentQuestionIndex >= 0 && currentQuestionIndex < allQuestions.length - 1;

  const isExamConfirmed = examConfirmed || Boolean(startedAt);
  const readyPromptOpen = Boolean(
    hydrated && test && selectedPassages.length > 0 && !submittedAt && !isExamConfirmed,
  );

  useEffect(() => {
    if (hydrated && submittedAt) {
      router.replace("/review");
    }
  }, [hydrated, submittedAt, router]);

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitOpen(false);

    const result = useExamStore.getState().submit();
    if (!result) {
      setSubmitting(false);
      submittingRef.current = false;
      return;
    }

    try {
      await saveCurrentAttempt(useExamStore.getState());
    } catch {
      // The attempt still lives in IndexedDB/session storage; Review remains usable.
    }
    router.replace("/review");
  }, [router]);

  const { remaining, elapsed, isUntimed, isWarning, isCritical } = useExamTimer({
    startedAt,
    durationSeconds,
    timerMode,
    isPaused,
    accumulatedElapsedSeconds,
    active: Boolean(hydrated && test && !submittedAt && isExamConfirmed),
    onExpire: () => {
      void handleSubmit();
    },
  });

  useEffect(() => {
    if (!test || submittedAt) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [test, submittedAt]);

  const initialTitleRef = useRef<string | null>(null);

  useEffect(() => {
    if (!test) return;
    if (initialTitleRef.current === null) {
      initialTitleRef.current = document.title;
    }
    if (!isExamConfirmed) {
      document.title = "Ready · IELTS Reading";
    } else if (isPaused) {
      document.title = `Paused (${formatClock(remaining)}) · IELTS Reading`;
    } else if (isUntimed) {
      document.title = `Elapsed ${formatClock(elapsed)} · IELTS Reading`;
    } else {
      document.title = `${formatClock(remaining)} · IELTS Reading`;
    }
  }, [remaining, elapsed, isUntimed, isPaused, test, isExamConfirmed]);

  useEffect(() => {
    return () => {
      if (initialTitleRef.current !== null) {
        document.title = initialTitleRef.current;
        initialTitleRef.current = null;
      }
    };
  }, []);

  const persistSplit = useCallback((value: number) => {
    const clamped = Math.round(clamp(value, MIN_SPLIT, MAX_SPLIT) * 10) / 10;
    try {
      window.sessionStorage.setItem(SPLIT_STORAGE_KEY, String(clamped));
      window.dispatchEvent(new Event(SPLIT_EVENT));
    } catch {
      // Ignore storage access errors.
    }
    return clamped;
  }, []);

  const handleSplitPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !layoutRef.current) return;
    event.preventDefault();
    let latest = splitPercent;
    setDragSplit(latest);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const rect = layoutRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const ratio = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      latest = Math.round(clamp(ratio, MIN_SPLIT, MAX_SPLIT) * 10) / 10;
      setDragSplit(latest);
    };

    const onPointerUp = () => {
      persistSplit(latest);
      setDragSplit(null);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const handleSplitKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      persistSplit(splitPercent - 2);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      persistSplit(splitPercent + 2);
    } else if (event.key === "Home") {
      event.preventDefault();
      persistSplit(MIN_SPLIT);
    } else if (event.key === "End") {
      event.preventDefault();
      persistSplit(MAX_SPLIT);
    } else if (event.key === "Enter" || event.key === "0") {
      event.preventDefault();
      persistSplit(50);
    }
  };

  const goToQuestion = useCallback(
    (number: number) => {
      const passage = selectedPassages.find((item) =>
        item.groups.some((group) => group.questions.some((question) => question.number === number)),
      );
      if (!passage) return;
      setActivePassageId(passage.id);
      setActiveQuestion(number);
      setView("questions");
      window.setTimeout(() => {
        document.getElementById(`q-${number}`)?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 60);
    },
    [selectedPassages],
  );

  const goPrevQuestion = useCallback(() => {
    if (!canPrev) return;
    goToQuestion(allQuestions[currentQuestionIndex - 1].number);
  }, [allQuestions, canPrev, currentQuestionIndex, goToQuestion]);

  const goNextQuestion = useCallback(() => {
    if (!canNext) return;
    goToQuestion(allQuestions[currentQuestionIndex + 1].number);
  }, [allQuestions, canNext, currentQuestionIndex, goToQuestion]);

  useEffect(() => {
    if (!isExamConfirmed || readyPromptOpen || submitOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable ||
          target.getAttribute("role") === "separator"
        ) {
          return;
        }
      }
      if (document.querySelector('[role="dialog"]')) return;

      if (event.key === "ArrowLeft" && canPrev) {
        event.preventDefault();
        goPrevQuestion();
      } else if (event.key === "ArrowRight" && canNext) {
        event.preventDefault();
        goNextQuestion();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canNext, canPrev, goNextQuestion, goPrevQuestion, isExamConfirmed, readyPromptOpen, submitOpen]);

  const goToPassage = (passageId: string) => {
    const passage = selectedPassages.find((item) => item.id === passageId);
    if (!passage) return;
    setActivePassageId(passage.id);
    setActiveQuestion(passage.groups[0]?.questions[0]?.number ?? 0);
    setView("questions");
  };

  const toggleNotes = () => {
    setNotesOpen((open) => {
      const next = !open;
      if (next) {
        setView("passage");
      }
      return next;
    });
  };

  const handleReadyTimerMode = (mode: TimerMode) => {
    setTimerConfig(mode, customDurationMinutes);
  };

  const handleReadyCustomMinutes = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(
      CUSTOM_DURATION_MAX_MINUTES,
      Math.max(CUSTOM_DURATION_MIN_MINUTES, parsed),
    );
    setTimerConfig("custom", clamped);
  };

  if (!hydrated) {
    return (
      <div className={styles.examLoading}>
        <Loader2 size={24} className={styles.spin} />
        <span>Restoring your exam...</span>
      </div>
    );
  }

  if (!test || !selectedPassages.length) {
    return (
      <div className={styles.emptyExam}>
        <Logo />
        <div className={styles.emptyIcon}>
          <FileWarning size={28} />
        </div>
        <h1>No active test found</h1>
        <p>Upload a .doc, .docx, or .pdf file to start a new Reading test.</p>
        <Button onClick={() => router.push("/practice?skill=reading")} iconLeft={<ArrowLeft size={16} />}>
          Back to Practice
        </Button>
      </div>
    );
  }

  if (submittedAt) {
    return (
      <div className={styles.examLoading}>
        <Loader2 size={24} className={styles.spin} />
        <span>Opening Review...</span>
      </div>
    );
  }

  const unanswered = allQuestions.length - answeredCount;
  const readyDurationLabel =
    timerMode === "untimed" ? "Untimed" : formatDuration(durationSeconds);

  return (
    <div
      className={styles.examPage}
      data-exam-font={prefs.fontSize}
      data-exam-contrast={prefs.contrast}
    >
      <ExamHeader
        fileName={test.fileName}
        remaining={remaining}
        timerMode={timerMode}
        isUntimed={isUntimed}
        isPaused={isPaused}
        isWarning={isWarning}
        isCritical={isCritical}
        view={view}
        notesOpen={notesOpen}
        notesCount={activeNotesCount}
        prefs={prefs}
        onPrefsChange={handlePrefsChange}
        onTogglePause={togglePause}
        onView={setView}
        onToggleNotes={toggleNotes}
        onSubmit={() => setSubmitOpen(true)}
        submitting={submitting}
      />

      <main
        ref={layoutRef}
        className={styles.examLayout}
        data-view={view}
        data-resizing={resizing ? "true" : undefined}
        style={{ "--split-left": `${splitPercent}%` } as CSSProperties}
      >
        {activePassage && annotations[activePassage.id] && (
          <PassagePanel
            key={`passage-${activePassage.id}`}
            passage={activePassage}
            annotation={annotations[activePassage.id]}
            notesOpen={notesOpen}
            onCloseNotes={() => setNotesOpen(false)}
            onSave={(annotation) => savePassageAnnotation(activePassage.id, annotation)}
          />
        )}

        <div
          className={styles.splitHandle}
          data-active={resizing ? "true" : undefined}
          role="separator"
          aria-orientation="vertical"
          aria-label="Drag to resize passage and question panes"
          aria-valuemin={MIN_SPLIT}
          aria-valuemax={MAX_SPLIT}
          aria-valuenow={Math.round(splitPercent)}
          tabIndex={0}
          title="Drag to resize · Double-click to reset 50/50"
          onPointerDown={handleSplitPointerDown}
          onDoubleClick={() => persistSplit(50)}
          onKeyDown={handleSplitKeyDown}
        >
          <span className={styles.splitThumb} aria-hidden="true">
            <ChevronsLeftRight size={13} />
          </span>
        </div>

        {activePassage && (
          <QuestionPanel
            key={`questions-${activePassage.id}`}
            passage={activePassage}
            answers={answers}
            flaggedQuestions={flaggedQuestions}
            activeQuestion={effectiveQuestion}
            onAnswer={setAnswer}
            onToggleFlag={toggleFlag}
            onActive={setActiveQuestion}
          />
        )}
      </main>

      <QuestionNav
        passages={selectedPassages}
        answers={answers}
        flaggedQuestions={flaggedQuestions}
        activeQuestion={effectiveQuestion}
        activePassageId={activePassage?.id ?? ""}
        canPrev={canPrev}
        canNext={canNext}
        onPrev={goPrevQuestion}
        onNext={goNextQuestion}
        onSelect={goToQuestion}
        onPassage={goToPassage}
      />

      <Modal
        open={readyPromptOpen}
        title="Ready to start your Reading test?"
        description="The timer stays paused until you click Start Test."
        onClose={() => router.push("/practice?skill=reading")}
        closeOnBackdrop={false}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => router.push("/practice?skill=reading")}
              iconLeft={<ArrowLeft size={15} />}
            >
              Back to Practice
            </Button>
            <Button
              variant="brand"
              onClick={confirmExamStart}
              iconLeft={<Play size={15} />}
            >
              Start Test
            </Button>
          </>
        }
      >
        <div className={styles.readyFileRow}>
          <FileText size={16} />
          <span>{test.fileName}</span>
        </div>

        <div className={styles.submitSummary}>
          <div>
            <span>Passages</span>
            <strong>{selectedPassages.length}</strong>
          </div>
          <div>
            <span>Questions</span>
            <strong>{allQuestions.length}</strong>
          </div>
          <div>
            <span>Duration</span>
            <strong>{readyDurationLabel}</strong>
          </div>
        </div>

        <div className={styles.readyTimerBox}>
          <span className={styles.readyTimerLabel}>Timer mode</span>
          <div className={styles.readyTimerRow}>
            <div className={styles.readySegmented} role="group" aria-label="Timer mode">
              {(["timed", "custom", "untimed"] as TimerMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={cn(
                    styles.readySegmentBtn,
                    timerMode === mode && styles.readySegmentBtnActive,
                  )}
                  aria-pressed={timerMode === mode}
                  onClick={() => handleReadyTimerMode(mode)}
                >
                  {mode === "timed" ? "Timed" : mode === "custom" ? "Custom" : "Untimed"}
                </button>
              ))}
            </div>
            {timerMode === "custom" && (
              <label className={styles.readyCustomInput}>
                <input
                  type="number"
                  min={CUSTOM_DURATION_MIN_MINUTES}
                  max={CUSTOM_DURATION_MAX_MINUTES}
                  value={customDurationMinutes ?? 60}
                  onChange={(event) => handleReadyCustomMinutes(event.target.value)}
                  aria-label="Custom duration in minutes"
                />
                <span>min</span>
              </label>
            )}
          </div>
        </div>

        <div className={styles.submitNote}>
          <Clock3 size={15} />
          <span>
            {timerMode === "untimed"
              ? "Practice at your own pace with an elapsed timer and pause control. Highlight text and add notes in the passage pane."
              : "You can highlight text and add notes in the passage pane. Your test submits automatically when time expires."}
          </span>
        </div>
      </Modal>

      <Modal
        open={submitOpen}
        title="Submit Reading Test?"
        description="Once submitted, you cannot change your answers."
        onClose={() => setSubmitOpen(false)}
        closeOnBackdrop={!submitting}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSubmitOpen(false)} disabled={submitting}>
              Continue test
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleSubmit()}
              loading={submitting}
              iconLeft={<Clock3 size={16} />}
            >
              Submit
            </Button>
          </>
        }
      >
        <div className={styles.submitSummary}>
          <div>
            <span>Answered</span>
            <strong>
              {answeredCount}/{allQuestions.length}
            </strong>
          </div>
          <div>
            <span>Unanswered</span>
            <strong className={unanswered > 0 ? styles.warnText : undefined}>{unanswered}</strong>
          </div>
          <div>
            <span>{isUntimed ? "Elapsed time" : "Time remaining"}</span>
            <strong>{formatClock(isUntimed ? elapsed : remaining)}</strong>
          </div>
        </div>

        {unanswered > 0 && (
          <div className={styles.submitWarning}>
            <AlertTriangle size={16} />
            <span>
              {unanswered} {unanswered === 1 ? "question is" : "questions are"} still unanswered.
              You can still submit and review your answers afterward.
            </span>
          </div>
        )}

        {flaggedCount > 0 && (
          <div className={styles.submitNote}>
            <Flag size={15} />
            <span>
              You flagged {flaggedCount} {flaggedCount === 1 ? "question" : "questions"} for review.
              You can filter by Flagged after submitting.
            </span>
          </div>
        )}

        <div className={styles.submitNote}>
          <Clock3 size={15} />
          <span>
            {isUntimed
              ? `Time spent: ${formatDuration(elapsed)} (Untimed)`
              : `Time spent: ${formatDuration(elapsed)} / ${formatDuration(durationSeconds)}`}
          </span>
        </div>
      </Modal>
    </div>
  );
}
