"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Download,
  Eye,
  FileText,
  History,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
  Upload,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { AttemptRecord, IeltsModule, SelfGrade } from "@/lib/types";
import { createBackupEnvelope, parseBackupEnvelope } from "@/lib/backup";
import {
  estimateBandScore,
  formatBand,
  loadBandModule,
  saveBandModule,
} from "@/lib/band-score";
import { getTestQuestions } from "@/lib/parser/parse-reading";
import { computeResult } from "@/lib/scoring";
import { cn, formatDateTime, formatDuration, percent } from "@/lib/utils";
import { useExamStore } from "@/features/reading/store/exam-store";
import {
  clearAttempts,
  deleteAttempt,
  getAttempts,
  importAttempts,
  updateAttemptReview,
} from "@/features/reading/history/db";
import { ReviewQuestionCard } from "@/features/reading/components/review/review-question-card";
import styles from "./history.module.css";

type GradingFilter = "all" | "auto" | "self";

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

function scorePercent(attempt: AttemptRecord) {
  return percent(attempt.score, attempt.totalQuestions);
}

function ScoreTrendChart({
  attempts,
  bandModule,
  onSelect,
}: {
  attempts: AttemptRecord[];
  bandModule: IeltsModule;
  onSelect: (attempt: AttemptRecord) => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const ordered = useMemo(
    () => [...attempts].sort((a, b) => a.submittedAt - b.submittedAt),
    [attempts],
  );

  if (ordered.length < 2) {
    return (
      <section className={styles.chartCard} aria-label="Score trend">
        <div className={styles.chartHead}>
          <h2>
            <TrendingUp size={17} />
            Score Over Time
          </h2>
        </div>
        <p className={styles.chartEmpty}>
          Complete at least 2 tests to see your accuracy trend over time.
        </p>
      </section>
    );
  }

  const width = 760;
  const height = 210;
  const padLeft = 42;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const points = ordered.map((attempt, index) => {
    const pct = scorePercent(attempt);
    const x =
      ordered.length === 1
        ? padLeft + plotW / 2
        : padLeft + (index / (ordered.length - 1)) * plotW;
    const y = padTop + (1 - pct / 100) * plotH;
    const band = estimateBandScore(attempt.score, attempt.totalQuestions, bandModule);
    return { attempt, pct, x, y, band };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const hovered = hoveredId ? points.find((pt) => pt.attempt.id === hoveredId) ?? null : null;
  const ticks = [0, 25, 50, 75, 100];

  return (
    <section className={styles.chartCard} aria-label="Score trend">
      <div className={styles.chartHead}>
        <div>
          <h2>
            <TrendingUp size={17} />
            Score Over Time
          </h2>
          <p>
            {ordered.length} {ordered.length === 1 ? "attempt" : "attempts"} ·{" "}
            {bandModule === "academic" ? "Academic" : "General Training"} band estimate
          </p>
        </div>
        {hovered && (
          <div className={styles.chartTooltipLive}>
            <strong>{hovered.attempt.fileName}</strong>
            <span>
              {hovered.attempt.score}/{hovered.attempt.totalQuestions} ({hovered.pct}%) · Band{" "}
              {formatBand(hovered.band.band)} ·{" "}
              {new Date(hovered.attempt.submittedAt).toLocaleDateString()}
            </span>
          </div>
        )}
      </div>

      <div className={styles.chartWrap}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className={styles.chartSvg}
          role="img"
          aria-label="Line chart showing reading test accuracy percentages over time"
        >
          {ticks.map((tick) => {
            const y = padTop + (1 - tick / 100) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--hairline)"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--muted)"
                  fontSize={11}
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="rgba(23, 25, 29, 0.05)" />
          <path
            d={linePath}
            fill="none"
            stroke="var(--blue)"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {points.map((pt, idx) => {
            const isHovered = hoveredId === pt.attempt.id;
            const showDate =
              idx === 0 ||
              idx === points.length - 1 ||
              (points.length > 4 && idx === Math.floor(points.length / 2));
            return (
              <g key={pt.attempt.id}>
                {showDate && (
                  <text
                    x={pt.x}
                    y={height - 8}
                    textAnchor={idx === 0 ? "start" : idx === points.length - 1 ? "end" : "middle"}
                    fill="var(--muted)"
                    fontSize={10.5}
                  >
                    {new Date(pt.attempt.submittedAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </text>
                )}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isHovered ? 6.5 : 4.5}
                  fill={isHovered ? "var(--ielts-red)" : "#ffffff"}
                  stroke={isHovered ? "var(--ielts-red)" : "var(--blue)"}
                  strokeWidth={2.5}
                  className={styles.chartPoint}
                  tabIndex={0}
                  role="button"
                  aria-label={`${pt.attempt.fileName}: ${pt.pct}%, Band ${formatBand(pt.band.band)}`}
                  onMouseEnter={() => setHoveredId(pt.attempt.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(pt.attempt.id)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => onSelect(pt.attempt)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(pt.attempt);
                    }
                  }}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}

export function HistoryScreen() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<AttemptRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AttemptRecord | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [gradingFilter, setGradingFilter] = useState<GradingFilter>("all");

  const bandModule = useSyncExternalStore(
    subscribeBandModule,
    loadBandModule,
    getServerBandModule,
  );

  const handleBandModuleChange = useCallback((next: IeltsModule) => {
    saveBandModule(next);
    window.dispatchEvent(new Event(BAND_MODULE_EVENT));
  }, []);

  const loadHistory = useCallback(async () => {
    const records = await getAttempts();
    setAttempts(records);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAttempts()
      .then((records) => {
        if (!cancelled) setAttempts(records);
      })
      .catch(() => {
        if (!cancelled) setError("Unable to load attempt history in this browser.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredAttempts = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return attempts.filter((attempt) => {
      if (gradingFilter === "auto" && !attempt.autoGraded) return false;
      if (gradingFilter === "self" && attempt.autoGraded) return false;
      if (trimmed && !attempt.fileName.toLowerCase().includes(trimmed)) return false;
      return true;
    });
  }, [attempts, gradingFilter, query]);

  const stats = useMemo(() => {
    if (!attempts.length) return null;
    const totalPercent = attempts.reduce((sum, attempt) => sum + scorePercent(attempt), 0);
    const best = Math.max(...attempts.map(scorePercent));
    const totalSeconds = attempts.reduce((sum, attempt) => sum + attempt.timeSpentSeconds, 0);
    const avgBandSum = attempts.reduce(
      (sum, attempt) =>
        sum + estimateBandScore(attempt.score, attempt.totalQuestions, bandModule).band,
      0,
    );
    const avgBand = Math.round((avgBandSum / attempts.length) * 2) / 2;
    return {
      count: attempts.length,
      average: Math.round(totalPercent / attempts.length),
      best,
      avgBand,
      totalSeconds,
    };
  }, [attempts, bandModule]);

  const selectedQuestions = selected
    ? getTestQuestions(selected.test, selected.selectedPassageIds)
    : [];

  const handleRetake = (attempt: AttemptRecord) => {
    useExamStore.getState().beginTest(attempt.test, attempt.selectedPassageIds, {
      timerMode: attempt.timerMode ?? "timed",
    });
    router.push("/exam");
  };

  const handleUpdateSelectedReview = (
    updater: (current: AttemptRecord["review"]) => AttemptRecord["review"],
  ) => {
    if (!selected) return;
    const nextReview = updater(selected.review);
    const recomputed = computeResult(
      selected.test,
      selected.selectedPassageIds,
      selected.answers,
      nextReview,
      selected.autoGraded,
    );
    const updated: AttemptRecord = {
      ...selected,
      review: nextReview,
      score: recomputed.score,
    };
    setSelected(updated);
    setAttempts((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    void updateAttemptReview(updated.id, updated.review, updated.score).catch(() => {
      setError("Could not save changes to this attempt.");
    });
  };

  const handleGradeChange = (questionNumber: number, grade: SelfGrade) => {
    handleUpdateSelectedReview((current) => {
      const nextGrades = { ...current.grades };
      if (grade === null) {
        delete nextGrades[questionNumber];
      } else {
        nextGrades[questionNumber] = grade;
      }
      return {
        ...current,
        grades: nextGrades,
        updatedAt: Date.now(),
      };
    });
  };

  const handleExplanationChange = (questionNumber: number, text: string) => {
    handleUpdateSelectedReview((current) => ({
      ...current,
      explanations: {
        ...current.explanations,
        [questionNumber]: text,
      },
      updatedAt: Date.now(),
    }));
  };

  const handleExport = () => {
    setError(null);
    const envelope = createBackupEnvelope(attempts);
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mock-room-history-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setNotice(
      `Exported ${attempts.length} ${attempts.length === 1 ? "attempt" : "attempts"} to JSON.`,
    );
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = parseBackupEnvelope(text);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      const { added, skipped } = await importAttempts(parsed.envelope.attempts);
      await loadHistory();
      setNotice(
        `Imported ${added} ${added === 1 ? "attempt" : "attempts"}${skipped > 0 ? ` (${skipped} duplicate${skipped === 1 ? "" : "s"} skipped)` : ""}.`,
      );
    } catch {
      setError("Failed to import backup file.");
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteAttempt(deleteTarget.id);
      setAttempts((current) => current.filter((attempt) => attempt.id !== deleteTarget.id));
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
    } catch {
      setError("Unable to delete this attempt. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const confirmClear = async () => {
    setBusy(true);
    try {
      await clearAttempts();
      setAttempts([]);
      setSelected(null);
      setClearOpen(false);
    } catch {
      setError("Unable to clear attempt history. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SiteHeader active="history" />
      <main className={`${styles.historyPage} ui-scope`}>
        <div className="page-shell">
          <nav className={styles.breadcrumb} aria-label="Breadcrumb">
            <ol>
              <li>
                <Link href="/">Home</Link>
              </li>
              <li>
                <span aria-current="page">History</span>
              </li>
            </ol>
          </nav>

          <div className={styles.pageHead}>
            <div className={styles.pageIntro}>
              <h1>Attempt History</h1>
              <p>
                Every test attempt is saved privately on this device. Export a JSON backup anytime
                to move or restore your progress.
              </p>
            </div>
            <div className={styles.headActions}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(event) => void handleImportFile(event)}
                className={styles.hiddenFileInput}
                aria-label="Import JSON backup file"
              />
              <Button
                variant="outline"
                iconLeft={<Upload size={15} />}
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
              >
                Import JSON
              </Button>
              {attempts.length > 0 && (
                <>
                  <Button
                    variant="outline"
                    iconLeft={<Download size={15} />}
                    onClick={handleExport}
                    disabled={busy}
                  >
                    Export JSON
                  </Button>
                  <Button
                    variant="outline"
                    className={styles.clearAllButton}
                    iconLeft={<Trash2 size={16} />}
                    onClick={() => setClearOpen(true)}
                  >
                    Clear all
                  </Button>
                </>
              )}
            </div>
          </div>

          {loading && (
            <div className={styles.loading}>
              <Loader2 size={22} className={styles.spin} />
              Loading history...
            </div>
          )}

          {!loading && error && (
            <div className={styles.error}>
              <AlertTriangle size={17} />
              {error}
            </div>
          )}

          {!loading && notice && (
            <div className={styles.noticeBanner} role="status">
              <CheckCircle2 size={16} />
              {notice}
            </div>
          )}

          {!loading && !attempts.length && (
            <div className={styles.empty}>
              <div className={styles.emptyIcon}>
                <History size={30} />
              </div>
              <h2>No attempts yet</h2>
              <p>
                Once you submit a Reading test, your score and answers will appear here. You can
                also import an existing JSON backup above.
              </p>
              <Button
                variant="brand"
                size="lg"
                onClick={() => router.push("/practice?skill=reading")}
                iconRight={<ArrowRight size={16} />}
              >
                Start your first test
              </Button>
            </div>
          )}

          {!loading && attempts.length > 0 && stats && (
            <>
              <div className={styles.moduleBar}>
                <span className={styles.moduleBarLabel}>Estimated Band Module</span>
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

              <div className={styles.stats}>
                <div className={styles.statCard}>
                  <div className={styles.statIcon}>
                    <BookOpen size={18} />
                  </div>
                  <div>
                    <span>Tests completed</span>
                    <strong>{stats.count}</strong>
                  </div>
                </div>
                <div className={styles.statCard}>
                  <div className={styles.statIcon}>
                    <BarChart3 size={18} />
                  </div>
                  <div>
                    <span>Average score</span>
                    <strong>{stats.average}%</strong>
                  </div>
                </div>
                <div className={styles.statCard}>
                  <div className={styles.statIcon}>
                    <CheckCircle2 size={18} />
                  </div>
                  <div>
                    <span>Avg est. band</span>
                    <strong>{formatBand(stats.avgBand)}</strong>
                  </div>
                </div>
                <div className={styles.statCard}>
                  <div className={styles.statIcon}>
                    <Clock3 size={18} />
                  </div>
                  <div>
                    <span>Total time</span>
                    <strong>{formatDuration(stats.totalSeconds)}</strong>
                  </div>
                </div>
              </div>

              <ScoreTrendChart
                attempts={attempts}
                bandModule={bandModule}
                onSelect={setSelected}
              />

              <div className={styles.filterToolbar}>
                <label className={styles.searchBox}>
                  <Search size={15} />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search by file name..."
                    aria-label="Search attempts by filename"
                  />
                </label>
                <div className={styles.gradingFilter} role="group" aria-label="Grading mode filter">
                  {(
                    [
                      { value: "all", label: "All" },
                      { value: "auto", label: "Auto-graded" },
                      { value: "self", label: "Self-graded" },
                    ] as Array<{ value: GradingFilter; label: string }>
                  ).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={cn(
                        styles.gradingFilterBtn,
                        gradingFilter === item.value && styles.gradingFilterBtnActive,
                      )}
                      aria-pressed={gradingFilter === item.value}
                      onClick={() => setGradingFilter(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.tableCard}>
                <div className={styles.tableHead}>
                  <span>Test</span>
                  <span>Submitted</span>
                  <span>Band</span>
                  <span>Score</span>
                  <span>Time</span>
                  <span>Grading</span>
                  <span />
                </div>
                <div className={styles.rows}>
                  {filteredAttempts.length === 0 ? (
                    <div className={styles.noMatch}>
                      No attempts match your search or grading filter.
                    </div>
                  ) : (
                    filteredAttempts.map((attempt) => {
                      const pct = scorePercent(attempt);
                      const band = estimateBandScore(
                        attempt.score,
                        attempt.totalQuestions,
                        bandModule,
                      );
                      return (
                        <div
                          key={attempt.id}
                          className={styles.row}
                          onClick={() => setSelected(attempt)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelected(attempt);
                            }
                          }}
                        >
                          <div className={styles.fileCell}>
                            <span className={styles.fileIcon}>
                              <FileText size={16} />
                            </span>
                            <span>
                              <strong>{attempt.fileName}</strong>
                              <small>
                                {attempt.passageCount}{" "}
                                {attempt.passageCount === 1 ? "passage" : "passages"} ·{" "}
                                {attempt.totalQuestions}{" "}
                                {attempt.totalQuestions === 1 ? "question" : "questions"}
                              </small>
                            </span>
                          </div>
                          <span className={styles.dateCell}>
                            <CalendarClock size={13} />
                            {formatDateTime(attempt.submittedAt)}
                          </span>
                          <span className={styles.bandCell}>
                            {formatBand(band.band)}
                          </span>
                          <span className={styles.scoreCell}>
                            <strong>{attempt.score}</strong>/{attempt.totalQuestions}
                            <em>{pct}%</em>
                          </span>
                          <span>{formatDuration(attempt.timeSpentSeconds)}</span>
                          <span className={attempt.autoGraded ? styles.modeAuto : styles.modeSelf}>
                            {attempt.autoGraded ? "Auto-graded" : "Self-graded"}
                          </span>
                          <div className={styles.rowActions}>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleRetake(attempt);
                              }}
                              title="Retake test"
                              aria-label="Retake test"
                            >
                              <RotateCcw size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelected(attempt);
                              }}
                              title="View details"
                              aria-label="View details"
                            >
                              <Eye size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setDeleteTarget(attempt);
                              }}
                              title="Delete attempt"
                              aria-label="Delete attempt"
                              className={styles.deleteButton}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      <Modal
        redesign
        open={Boolean(selected)}
        title={selected?.fileName ?? "Attempt details"}
        description={
          selected
            ? `${formatDateTime(selected.submittedAt)} · ${selected.passageCount} ${selected.passageCount === 1 ? "passage" : "passages"} · ${formatDuration(selected.timeSpentSeconds)}`
            : undefined
        }
        onClose={() => setSelected(null)}
        size="lg"
        footer={
          <>
            {selected && (
              <>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDeleteTarget(selected);
                    setSelected(null);
                  }}
                  iconLeft={<Trash2 size={15} />}
                >
                  Delete attempt
                </Button>
                <Button
                  variant="brand"
                  onClick={() => handleRetake(selected)}
                  iconLeft={<RotateCcw size={15} />}
                >
                  Retake test
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Close
            </Button>
          </>
        }
      >
        {selected && (
          <div className={styles.detail}>
            <div className={styles.detailSummary}>
              <div>
                <span>Score</span>
                <strong>
                  {selected.score}/{selected.totalQuestions}
                </strong>
              </div>
              <div>
                <span>Accuracy</span>
                <strong>{scorePercent(selected)}%</strong>
              </div>
              <div>
                <span>Est. Band</span>
                <strong>
                  {formatBand(
                    estimateBandScore(selected.score, selected.totalQuestions, bandModule).band,
                  )}
                </strong>
              </div>
              <div>
                <span>Mode</span>
                <strong>{selected.autoGraded ? "Auto-graded" : "Self-graded"}</strong>
              </div>
            </div>

            {!selected.autoGraded && (
              <div className={styles.detailNote}>
                <AlertTriangle size={15} />
                Changes to self-grades and notes are saved automatically to your history.
              </div>
            )}

            <div className={styles.detailList}>
              {selectedQuestions.map((question) => (
                <ReviewQuestionCard
                  key={question.id}
                  question={question}
                  answer={selected.answers[question.number]}
                  review={selected.review}
                  autoGraded={selected.autoGraded}
                  flagged={Boolean(selected.flaggedQuestions?.[question.number])}
                  onGrade={
                    selected.autoGraded
                      ? undefined
                      : (grade) => handleGradeChange(question.number, grade)
                  }
                  onExplanation={(text) => handleExplanationChange(question.number, text)}
                />
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        redesign
        open={Boolean(deleteTarget)}
        title="Delete this attempt?"
        description="This action cannot be undone."
        onClose={() => setDeleteTarget(null)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void confirmDelete()}
              loading={busy}
              iconLeft={<Trash2 size={15} />}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className={styles.confirmText}>
          {deleteTarget?.fileName} · {deleteTarget ? formatDateTime(deleteTarget.submittedAt) : ""}
        </p>
      </Modal>

      <Modal
        redesign
        open={clearOpen}
        title="Clear all attempt history?"
        description="All attempts, scores, and notes saved on this device will be permanently removed."
        onClose={() => setClearOpen(false)}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setClearOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void confirmClear()}
              loading={busy}
              iconLeft={<Trash2 size={15} />}
            >
              Clear all
            </Button>
          </>
        }
      >
        <div className={styles.confirmText}>
          <AlertTriangle size={16} />
          This cannot be recovered once deleted.
        </div>
      </Modal>
    </>
  );
}
