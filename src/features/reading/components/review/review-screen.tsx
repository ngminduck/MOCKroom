"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  History,
  ListFilter,
  Loader2,
  MessageSquareText,
  Sparkles,
  StickyNote,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import type { IeltsModule, Question, SelfGrade } from "@/lib/types";
import { QUESTION_TYPE_LABELS } from "@/lib/constants";
import {
  computeTypeBreakdown,
  estimateBandScore,
  formatBand,
  loadBandModule,
  saveBandModule,
} from "@/lib/band-score";
import { computeResult, getQuestionStatus } from "@/lib/scoring";
import { cn, formatDateTime, formatDuration, percent } from "@/lib/utils";
import { useExamStore } from "@/features/reading/store/exam-store";
import { saveCurrentAttempt } from "@/features/reading/history/save-attempt";
import { updateAttemptReview } from "@/features/reading/history/db";
import { PassagePanel } from "@/features/reading/components/exam/passage-panel";
import { ReviewQuestionCard } from "./review-question-card";
import styles from "./review.module.css";

type Filter = "all" | "correct" | "incorrect" | "unanswered" | "ungraded" | "flagged";

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "correct", label: "Correct" },
  { value: "incorrect", label: "Incorrect" },
  { value: "unanswered", label: "Unanswered" },
  { value: "ungraded", label: "Ungraded" },
  { value: "flagged", label: "Flagged" },
];

const BAND_MODULE_EVENT = "ielts-band-module-change";

function subscribeBandModule(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(BAND_MODULE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(BAND_MODULE_EVENT, callback);
  };
}

const getServerBandModule = (): IeltsModule => "academic";

export function ReviewScreen() {
  const router = useRouter();
  const hydrated = useExamStore((state) => state.hydrated);
  const test = useExamStore((state) => state.test);
  const selectedPassageIds = useExamStore((state) => state.selectedPassageIds);
  const answers = useExamStore((state) => state.answers);
  const annotations = useExamStore((state) => state.annotations);
  const flaggedQuestions = useExamStore((state) => state.flaggedQuestions);
  const review = useExamStore((state) => state.review);
  const autoGraded = useExamStore((state) => state.autoGraded);
  const score = useExamStore((state) => state.score);
  const submittedAt = useExamStore((state) => state.submittedAt);
  const timerMode = useExamStore((state) => state.timerMode);
  const durationSeconds = useExamStore((state) => state.durationSeconds);
  const timeSpentSeconds = useExamStore((state) => state.timeSpentSeconds);
  const attemptId = useExamStore((state) => state.attemptId);
  const setSelfGrade = useExamStore((state) => state.setSelfGrade);
  const setExplanation = useExamStore((state) => state.setExplanation);

  const [filter, setFilter] = useState<Filter>("all");
  const [showPassage, setShowPassage] = useState(false);
  const [activePassageId, setActivePassageId] = useState("");
  const [passageNotesOpen, setPassageNotesOpen] = useState(false);

  const bandModule = useSyncExternalStore(
    subscribeBandModule,
    loadBandModule,
    getServerBandModule,
  );

  const handleBandModuleChange = useCallback((next: IeltsModule) => {
    saveBandModule(next);
    window.dispatchEvent(new Event(BAND_MODULE_EVENT));
  }, []);

  const selectedPassages = useMemo(
    () => test?.passages.filter((passage) => selectedPassageIds.includes(passage.id)) ?? [],
    [test, selectedPassageIds],
  );

  const activePassage =
    selectedPassages.find((passage) => passage.id === activePassageId) ?? selectedPassages[0];

  const questions = useMemo(
    () => selectedPassages.flatMap((passage) => passage.groups.flatMap((group) => group.questions)),
    [selectedPassages],
  );

  const result = useMemo(() => {
    if (!test) return null;
    return computeResult(test, selectedPassageIds, answers, review, autoGraded);
  }, [test, selectedPassageIds, answers, review, autoGraded]);

  const counts = useMemo(() => {
    const base: Record<Filter, number> = {
      all: questions.length,
      correct: 0,
      incorrect: 0,
      unanswered: 0,
      ungraded: 0,
      flagged: 0,
    };
    questions.forEach((question) => {
      const status = getQuestionStatus(question, answers[question.number], review, autoGraded);
      base[status] += 1;
      if (flaggedQuestions[question.number]) {
        base.flagged += 1;
      }
    });
    return base;
  }, [questions, answers, review, autoGraded, flaggedQuestions]);

  const typeBreakdown = useMemo(
    () => computeTypeBreakdown(questions, answers, review, autoGraded),
    [questions, answers, review, autoGraded],
  );

  useEffect(() => {
    if (!hydrated || !attemptId || !submittedAt) return;
    saveCurrentAttempt(useExamStore.getState()).catch(() => undefined);
  }, [hydrated, attemptId, submittedAt]);

  useEffect(() => {
    if (!hydrated || !attemptId || !submittedAt) return;
    let flushed = false;
    const flush = () => {
      if (flushed) return;
      flushed = true;
      updateAttemptReview(attemptId, review, score).catch(() => undefined);
    };
    const timer = window.setTimeout(flush, 250);
    window.addEventListener("pagehide", flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [hydrated, attemptId, submittedAt, review, score]);

  const filteredPassages = selectedPassages
    .map((passage) => ({
      ...passage,
      groups: passage.groups
        .map((group) => ({
          ...group,
          questions: group.questions.filter((question) => {
            if (filter === "all") return true;
            if (filter === "flagged") return Boolean(flaggedQuestions[question.number]);
            return (
              getQuestionStatus(question, answers[question.number], review, autoGraded) === filter
            );
          }),
        }))
        .filter((group) => group.questions.length > 0),
    }))
    .filter((passage) => passage.groups.length > 0);

  if (!hydrated) {
    return (
      <div className={cn(styles.reviewLoading, "ui-scope")}>
        <Loader2 size={24} className={styles.spin} />
        Loading results...
      </div>
    );
  }

  if (!test || !submittedAt || !result) {
    return (
      <>
        <SiteHeader />
        <main className={cn(styles.reviewEmpty, "ui-scope")}>
          <div className={styles.emptyIcon}>
            <ClipboardCheck size={30} />
          </div>
          <h1>No test attempt to review</h1>
          <p>Complete a Reading test first, and your results will appear here.</p>
          <Button
            variant="brand"
            size="lg"
            onClick={() => router.push("/practice?skill=reading")}
            iconLeft={<ArrowLeft size={16} />}
          >
            Go to Practice
          </Button>
        </main>
      </>
    );
  }

  const total = result.total;
  const scorePercent = percent(score, total);
  const bandEstimate = estimateBandScore(score, total, bandModule);
  const gradedCount = counts.correct + counts.incorrect;
  const allGraded = autoGraded || gradedCount === total;
  const ringColor = autoGraded ? "var(--green)" : allGraded ? "var(--green)" : "var(--amber)";
  const activeAnnotation =
    activePassage && annotations[activePassage.id]
      ? annotations[activePassage.id]
      : activePassage
        ? { html: activePassage.html, notes: [] }
        : null;
  const activeNotesCount = activeAnnotation?.notes.length ?? 0;

  return (
    <>
      <SiteHeader />
      <main className={cn(styles.reviewPage, "ui-scope")}>
        <div className={cn("page-shell", showPassage && styles.reviewShellWide)}>
          <div className={styles.topActions}>
            <nav className={styles.breadcrumb} aria-label="Breadcrumb">
              <ol>
                <li>
                  <Link href="/">Home</Link>
                </li>
                <li>
                  <Link href="/practice">Practice</Link>
                </li>
                <li>
                  <span aria-current="page">Results</span>
                </li>
              </ol>
            </nav>
            <div className={styles.topActionRight}>
              <Button
                variant="outline"
                className={styles.historyButton}
                iconLeft={<History size={16} />}
                onClick={() => router.push("/history")}
              >
                History
              </Button>
            </div>
          </div>

          <section className={styles.summary}>
            <div className={styles.summaryMain}>
              <span className={styles.summaryKicker}>
                {autoGraded ? "Auto-graded" : "Self-graded"}
              </span>
              <h1>Reading Test Results</h1>
              <p className={styles.fileName}>{test.fileName}</p>
              <div className={styles.summaryMeta}>
                <span>
                  <Clock3 size={14} />
                  Submitted {formatDateTime(submittedAt)}
                </span>
                <span>
                  <Sparkles size={14} />
                  {selectedPassages.length}{" "}
                  {selectedPassages.length === 1 ? "passage" : "passages"}
                </span>
                <span>
                  <ClipboardCheck size={14} />
                  {timerMode === "untimed"
                    ? `${formatDuration(timeSpentSeconds)} (Untimed)`
                    : `${formatDuration(timeSpentSeconds)} / ${formatDuration(durationSeconds)}`}
                </span>
              </div>

              <div className={`${styles.modeNote} ${autoGraded ? "" : styles.modeNoteSelf}`}>
                {autoGraded ? (
                  <>
                    <CheckCircle2 size={16} />
                    <span>
                      Scored automatically using the answer key in your file (UK/US spelling,
                      optional words, and number-word equivalents handled automatically).
                    </span>
                  </>
                ) : (
                  <>
                    <MessageSquareText size={16} />
                    <span>
                      This file did not contain a complete answer key. Mark each answer below to
                      update your score ({gradedCount}/{total} graded).
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className={styles.scorePanel}>
              <div
                className={styles.scoreRing}
                style={{
                  background: `conic-gradient(${ringColor} ${scorePercent * 3.6}deg, var(--hairline) 0deg)`,
                }}
              >
                <div>
                  <strong>{score}</strong>
                  <span>/{total}</span>
                </div>
              </div>
              <div className={styles.scoreText}>
                <strong>{scorePercent}%</strong>
                <span>{autoGraded ? "accuracy" : "graded score"}</span>
              </div>

              <div className={styles.bandBox}>
                <div className={styles.bandHead}>
                  <span className={styles.bandLabel}>Estimated Band</span>
                  <div className={styles.moduleToggle} role="group" aria-label="IELTS module">
                    <button
                      type="button"
                      className={cn(
                        styles.moduleBtn,
                        bandModule === "academic" && styles.moduleBtnActive,
                      )}
                      aria-pressed={bandModule === "academic"}
                      onClick={() => handleBandModuleChange("academic")}
                    >
                      Academic
                    </button>
                    <button
                      type="button"
                      className={cn(
                        styles.moduleBtn,
                        bandModule === "general" && styles.moduleBtnActive,
                      )}
                      aria-pressed={bandModule === "general"}
                      onClick={() => handleBandModuleChange("general")}
                    >
                      General Training
                    </button>
                  </div>
                </div>
                <div className={styles.bandValueRow}>
                  <strong className={styles.bandValue}>{formatBand(bandEstimate.band)}</strong>
                  {bandEstimate.isScaled && (
                    <span className={styles.bandNote}>
                      Estimated (scaled from {total} {total === 1 ? "question" : "questions"} ·{" "}
                      {bandEstimate.scaledScore}/40)
                    </span>
                  )}
                </div>
              </div>

              <div className={styles.scoreStats}>
                <div>
                  <strong>{counts.correct}</strong>
                  <span>Correct</span>
                </div>
                <div>
                  <strong>{counts.incorrect}</strong>
                  <span>Incorrect</span>
                </div>
                <div>
                  <strong>{counts.unanswered}</strong>
                  <span>Blank</span>
                </div>
                {!autoGraded && (
                  <div>
                    <strong>{counts.ungraded}</strong>
                    <span>Ungraded</span>
                  </div>
                )}
              </div>
            </div>
          </section>

          {typeBreakdown.length > 0 && (
            <section className={styles.breakdownCard} aria-label="Accuracy by question type">
              <div className={styles.breakdownHead}>
                <div>
                  <h2>
                    <BarChart3 size={17} />
                    Accuracy by Question Type
                  </h2>
                  <p>Sorted weakest first so you know what to practice next.</p>
                </div>
              </div>
              <div className={styles.breakdownList}>
                {typeBreakdown.map((item) => {
                  const tone =
                    item.accuracy >= 80
                      ? styles.barGood
                      : item.accuracy >= 50
                        ? styles.barMid
                        : styles.barLow;
                  return (
                    <div key={item.type} className={styles.breakdownRow}>
                      <span className={styles.breakdownLabel}>{item.label}</span>
                      <div className={styles.breakdownTrack} aria-hidden="true">
                        <div
                          className={cn(styles.breakdownFill, tone)}
                          style={{ width: `${item.accuracy}%` }}
                        />
                      </div>
                      <span className={styles.breakdownStat}>
                        {item.correct}/{item.total} · {item.accuracy}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className={styles.filterBar}>
            <div className={styles.filterLabel}>
              <ListFilter size={15} />
              Filter
            </div>
            <div className={styles.filterTabs} role="tablist" aria-label="Filter questions">
              {FILTERS.filter((item) => item.value !== "ungraded" || !autoGraded).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.value}
                  className={filter === item.value ? styles.filterActive : undefined}
                  onClick={() => setFilter(item.value)}
                >
                  {item.label}
                  <span>{counts[item.value]}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className={cn(styles.passageToggleBtn, showPassage && styles.passageToggleActive)}
              onClick={() => setShowPassage((open) => !open)}
              aria-pressed={showPassage}
            >
              <BookOpen size={15} />
              {showPassage ? "Hide passage" : "Show passage"}
            </button>
          </div>

          <div className={cn(styles.reviewWorkspace, showPassage && styles.reviewWorkspaceSplit)}>
            {showPassage && activePassage && activeAnnotation && (
              <aside className={styles.reviewPassagePane} aria-label="Passage viewer">
                <div className={styles.reviewPassageHead}>
                  <div className={styles.reviewPassageTabs}>
                    {selectedPassages.map((passage) => (
                      <button
                        key={passage.id}
                        type="button"
                        className={cn(
                          styles.reviewPassageTab,
                          activePassage.id === passage.id && styles.reviewPassageTabActive,
                        )}
                        onClick={() => {
                          setActivePassageId(passage.id);
                          setPassageNotesOpen(false);
                        }}
                      >
                        Part {passage.number}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={cn(
                      styles.reviewNotesBtn,
                      passageNotesOpen && styles.reviewNotesBtnActive,
                    )}
                    onClick={() => setPassageNotesOpen((open) => !open)}
                    aria-pressed={passageNotesOpen}
                  >
                    <StickyNote size={14} />
                    Notes ({activeNotesCount})
                  </button>
                </div>
                <div className={styles.reviewPassageBody}>
                  <PassagePanel
                    key={`review-passage-${activePassage.id}`}
                    passage={activePassage}
                    annotation={activeAnnotation}
                    notesOpen={passageNotesOpen}
                    onCloseNotes={() => setPassageNotesOpen(false)}
                    readOnly
                  />
                </div>
              </aside>
            )}

            <div className={styles.reviewList}>
              {filteredPassages.length === 0 ? (
                <div className={styles.noResults}>
                  <ClipboardCheck size={26} />
                  <strong>No questions in this filter</strong>
                  <span>Choose another filter tab to inspect more questions.</span>
                </div>
              ) : (
                filteredPassages.map((passage) => (
                  <section key={passage.id} className={styles.passageBlock}>
                    <div className={styles.passageBlockHead}>
                      <span>Reading Passage {passage.number}</span>
                      <strong>{passage.title}</strong>
                    </div>
                    {passage.groups.map((group) => (
                      <div key={group.id} className={styles.groupBlock}>
                        <div className={styles.groupHead}>
                          <div>
                            <span>
                              Questions {group.rangeStart}–{group.rangeEnd}
                            </span>
                            <em>{QUESTION_TYPE_LABELS[group.type]}</em>
                          </div>
                          {group.instructions && <p>{group.instructions}</p>}
                        </div>
                        <div className={styles.reviewCards}>
                          {group.questions.map((question: Question) => (
                            <ReviewQuestionCard
                              key={question.id}
                              question={question}
                              answer={answers[question.number]}
                              review={review}
                              autoGraded={autoGraded}
                              flagged={Boolean(flaggedQuestions[question.number])}
                              onGrade={(grade: SelfGrade) =>
                                setSelfGrade(question.number, grade)
                              }
                              onExplanation={(text) => setExplanation(question.number, text)}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </section>
                ))
              )}
            </div>
          </div>

          <div className={styles.bottomActions}>
            <div>
              <strong>
                {autoGraded
                  ? "This test was scored automatically."
                  : allGraded
                    ? "You have graded every question."
                    : `${total - gradedCount} ${total - gradedCount === 1 ? "question" : "questions"} remaining to grade.`}
              </strong>
              <span>Your notes and scores are saved automatically in Attempt History.</span>
            </div>
            <Button
              variant="brand"
              size="lg"
              onClick={() => router.push("/practice?skill=reading")}
              iconRight={<ArrowRight size={16} />}
            >
              Start new test
            </Button>
          </div>
        </div>
      </main>
    </>
  );
}
