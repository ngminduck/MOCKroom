"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  FilePlus2,
  FileText,
  History,
  ListChecks,
  Loader2,
  Monitor,
  PenLine,
  PlayCircle,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { SiteHeader } from "@/components/site-header";
import { extractDocument } from "@/lib/parser/document";
import {
  composeTestFromPassages,
  getTestQuestions,
  parseReadingDocument,
} from "@/lib/parser/parse-reading";
import { MAX_PASSAGES_PER_TEST, PASSAGE_MINUTES } from "@/lib/constants";
import type { ParsedTest, TimerMode } from "@/lib/types";
import { useExamStore } from "@/features/reading/store/exam-store";
import { formatDuration } from "@/lib/utils";
import { Dropzone } from "./dropzone";
import { buildPickerEntries, ReadingPickerModal } from "./reading-picker-modal";
import styles from "./upload.module.css";

type Phase = "idle" | "parsing" | "loaded";

const STEPS = [
  {
    title: "Upload a Word or PDF test",
    description:
      "Add a .doc, .docx or .pdf file. Multi-column layouts are put in reading order. Scanned PDF pages are sent to our server for OCR.",
  },
  {
    title: "Choose up to 3 readings",
    description:
      "Review each reading's questions, edit titles or answer keys if needed, and pick your timer mode (timed, custom, or untimed).",
  },
  {
    title: "Practise and get your score",
    description:
      "Work in a split screen with highlighting, notes, and question flags. Answers, scores, and history stay private on your device.",
  },
];

function Breadcrumb({ current }: { current?: string }) {
  return (
    <nav className={styles.breadcrumb} aria-label="Breadcrumb">
      <ol>
        <li>
          <Link href="/">Home</Link>
        </li>
        <li>
          {current ? (
            <Link href="/practice" scroll={false}>
              Practice
            </Link>
          ) : (
            <span aria-current="page">Practice</span>
          )}
        </li>
        {current && (
          <li>
            <span aria-current="page">{current}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}

export function UploadScreen({ initialSkill }: { initialSkill?: string } = {}) {
  const router = useRouter();
  const isReadingView = initialSkill === "reading";

  const hydrated = useExamStore((state) => state.hydrated);
  const currentTest = useExamStore((state) => state.test);
  const submittedAt = useExamStore((state) => state.submittedAt);
  const currentScore = useExamStore((state) => state.score);
  const durationSeconds = useExamStore((state) => state.durationSeconds);
  const selectedPassageIds = useExamStore((state) => state.selectedPassageIds);
  const beginTest = useExamStore((state) => state.beginTest);
  const currentTotal = currentTest
    ? getTestQuestions(currentTest, selectedPassageIds).length
    : 0;

  const abortRef = useRef<AbortController | null>(null);
  const [mobileNoticeDismissed, setMobileNoticeDismissed] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [parseProgress, setParseProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
    stage: "parsing" | "ocr";
    detail?: string;
  } | null>(null);
  const [uploadedTests, setUploadedTests] = useState<ParsedTest[]>([]);
  const [selection, setSelection] = useState<string[]>([]);
  const [timerMode, setTimerMode] = useState<TimerMode>("timed");
  const [customMinutes, setCustomMinutes] = useState<number>(60);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const [fileErrors, setFileErrors] = useState<Array<{ fileName: string; message: string }>>([]);

  const openReading = () => {
    router.push("/practice?skill=reading", { scroll: false });
  };

  const readingCount = useMemo(
    () => uploadedTests.reduce((sum, test) => sum + test.passages.length, 0),
    [uploadedTests],
  );

  const handleCancelParse = () => {
    abortRef.current?.abort();
  };

  const handleFiles = async (files: File[], append = false) => {
    if (!files.length) return;
    setError(null);
    setCancelNotice(null);
    if (!append) setFileErrors([]);
    setPhase("parsing");

    const controller = new AbortController();
    abortRef.current = controller;

    const baseTests = append ? [...uploadedTests] : [];
    const batchErrors: Array<{ fileName: string; message: string }> = append ? [...fileErrors] : [];
    const added: ParsedTest[] = [];
    let cancelled = false;

    for (let index = 0; index < files.length; index += 1) {
      if (controller.signal.aborted) {
        cancelled = true;
        break;
      }
      const file = files[index]!;
      setParseProgress({
        current: index + 1,
        total: files.length,
        fileName: file.name,
        stage: "parsing",
      });

      try {
        const document = await extractDocument(file, {
          signal: controller.signal,
          onStageChange: (nextStage) =>
            setParseProgress((prev) => (prev ? { ...prev, stage: nextStage } : prev)),
          onProgress: (detail) =>
            setParseProgress((prev) => (prev ? { ...prev, detail } : prev)),
        });
        const test = parseReadingDocument({ ...document, fileName: file.name });
        baseTests.push(test);
        added.push(test);
      } catch (cause) {
        if (
          (cause instanceof DOMException && cause.name === "AbortError") ||
          controller.signal.aborted
        ) {
          cancelled = true;
          break;
        }
        const message =
          cause instanceof Error ? cause.message : "Unable to read file. Please try again.";
        batchErrors.push({ fileName: file.name, message });
      }
    }

    abortRef.current = null;
    setParseProgress(null);
    setUploadedTests(baseTests);
    setFileErrors(batchErrors);

    if (cancelled) {
      setCancelNotice(
        added.length > 0
          ? `Upload cancelled. Kept ${added.length} completed ${added.length === 1 ? "file" : "files"}.`
          : "Upload cancelled.",
      );
      setPhase(baseTests.length > 0 ? "loaded" : "idle");
      return;
    }

    if (baseTests.length === 0) {
      setSelection([]);
      setPickerOpen(false);
      setError(
        batchErrors.length === 1
          ? batchErrors[0]!.message
          : batchErrors.map((e) => `${e.fileName}: ${e.message}`).join(" · "),
      );
      setPhase("idle");
      return;
    }

    // Keep any readings already chosen; otherwise pre-select the first few from the new files.
    setSelection((current) => {
      if (current.length > 0) return current;
      const initial = buildPickerEntries(added.length ? added : baseTests)
        .slice(0, MAX_PASSAGES_PER_TEST)
        .map((entry) => entry.key);
      setCustomMinutes(Math.max(1, initial.length) * PASSAGE_MINUTES);
      return initial;
    });
    setPhase("loaded");
    if (added.length > 0) setPickerOpen(true);
  };

  const reset = () => {
    abortRef.current?.abort();
    setPhase("idle");
    setUploadedTests([]);
    setSelection([]);
    setPickerOpen(false);
    setError(null);
    setCancelNotice(null);
    setFileErrors([]);
    setParseProgress(null);
  };

  const handleUpdateTest = (updatedTest: ParsedTest) => {
    setUploadedTests((current) =>
      current.map((item) => (item.id === updatedTest.id ? updatedTest : item)),
    );
  };

  const handleRemoveTest = (testId: string) => {
    const nextTests = uploadedTests.filter((item) => item.id !== testId);
    if (nextTests.length === 0) {
      reset();
      return;
    }
    setUploadedTests(nextTests);
    setSelection((current) => current.filter((key) => !key.startsWith(`${testId}::`)));
  };

  const handleStart = () => {
    const byKey = new Map(buildPickerEntries(uploadedTests).map((entry) => [entry.key, entry]));
    const picked = selection
      .map((key) => byKey.get(key))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    if (!picked.length) return;
    const composed = composeTestFromPassages(
      picked.map((entry) => ({ test: entry.test, passageId: entry.passage.id })),
    );
    beginTest(
      composed,
      composed.passages.map((passage) => passage.id),
      { timerMode, customDurationMinutes: timerMode === "custom" ? customMinutes : null },
    );
    router.push("/exam");
  };

  const parsingLabel = parseProgress
    ? `${parseProgress.stage === "ocr" ? "Running text recognition (OCR)" : "Reading"} ${parseProgress.fileName}${parseProgress.total > 1 ? ` (${parseProgress.current}/${parseProgress.total})` : ""}${parseProgress.detail ? ` — ${parseProgress.detail}` : "…"}`
    : null;

  const hasActiveExam = hydrated && currentTest && !submittedAt;

  const sessionBanner = hasActiveExam ? (
    <div className={styles.resumeBanner}>
      <div className={styles.resumeIcon}>
        <PlayCircle size={20} />
      </div>
      <div className={styles.resumeInfo}>
        <strong>Reading test in progress</strong>
        <span>
          {currentTest.fileName} · {formatDuration(durationSeconds)}
        </span>
      </div>
      <Button variant="brand" size="sm" onClick={() => router.push("/exam")}>
        Resume
      </Button>
    </div>
  ) : hydrated && currentTest && submittedAt ? (
    <div className={styles.submittedBanner}>
      <div className={styles.submittedIcon}>
        <CheckCircle2 size={19} />
      </div>
      <div>
        <strong>
          Latest Reading test: {currentScore}/{currentTotal}
        </strong>
        <span>Review your answers or open attempt history.</span>
      </div>
      <div className={styles.submittedActions}>
        <button type="button" onClick={() => router.push("/review")}>
          Review
        </button>
        <button type="button" onClick={() => router.push("/history")}>
          <History size={14} />
          History
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div className={`${styles.pageRoot} ui-scope`}>
      <SiteHeader active="practice" />

      <main className={styles.main}>
        <section className={styles.practiceSection}>
          <div className="page-shell">
            {!mobileNoticeDismissed && (
              <div className={styles.mobileNotice} role="note">
                <Monitor size={20} aria-hidden="true" />
                <p>
                  <strong>Practice works best on a computer.</strong> The timed exam uses a
                  split screen for passages and questions, so a larger screen is easier to read
                  and answer on.
                </p>
                <button
                  type="button"
                  className={styles.mobileNoticeClose}
                  onClick={() => setMobileNoticeDismissed(true)}
                  aria-label="Dismiss notice"
                >
                  <X size={18} />
                </button>
              </div>
            )}
            {!isReadingView ? (
              <div className={styles.skillsView}>
                <Breadcrumb />

                <div className={styles.pageIntro}>
                  <h1>Practice for your IELTS test</h1>
                  <p className={styles.practiceLede}>
                    Upload your own test papers and practise in a timed, computer-based exam
                    screen with automatic scoring.
                  </p>
                </div>

                {sessionBanner}

                <div className={styles.skillGrid} id="skills">
                  <article className={styles.skillCard}>
                    <div className={styles.skillCardHead}>
                      <span className={styles.skillIcon}>
                        <BookOpenCheck size={24} strokeWidth={1.9} />
                      </span>
                      <div>
                        <h2>Reading</h2>
                        <p className={styles.skillMeta}>Academic and General Training</p>
                      </div>
                    </div>
                    <ul className={styles.skillList}>
                      <li>Upload any .doc, .docx or .pdf reading test</li>
                      <li>Passages, questions and answer keys detected for you</li>
                      <li>Timed split-screen exam with highlighting and notes</li>
                      <li>Automatic scoring and answer review</li>
                    </ul>
                    <Button
                      variant="brand"
                      size="lg"
                      className={styles.skillCta}
                      onClick={openReading}
                      iconRight={<ArrowRight size={17} strokeWidth={2.2} />}
                    >
                      Start Reading practice
                    </Button>
                  </article>

                  <article className={`${styles.skillCard} ${styles.skillCardDisabled}`}>
                    <div className={styles.skillCardHead}>
                      <span className={`${styles.skillIcon} ${styles.skillIconMuted}`}>
                        <PenLine size={24} strokeWidth={1.9} />
                      </span>
                      <div>
                        <h2>Writing</h2>
                        <p className={styles.skillMeta}>Task 1 and Task 2</p>
                      </div>
                      <span className={styles.comingSoonLabel}>Coming soon</span>
                    </div>
                    <ul className={styles.skillList}>
                      <li>Timed writing workspace with a live word counter</li>
                      <li>Upload your own prompts</li>
                      <li>Structured self-review checklist</li>
                    </ul>
                    <p className={styles.skillNote}>Available in a future update.</p>
                  </article>
                </div>
              </div>
            ) : (
              <div className={styles.readingView}>
                <Breadcrumb current="Reading" />

                <div className={styles.heroLayout}>
                  <div className={styles.heroCopy}>
                    <h1>IELTS Reading practice</h1>
                    <p className={styles.lede}>
                      Upload your Word or PDF reading test and practise on a computer-based exam
                      screen. We detect the passages, questions and answer keys for you, including
                      multi-column layouts and scanned PDFs.
                    </p>

                    <ul className={styles.heroPoints}>
                      <li>
                        <CheckCircle2 size={18} />
                        Works with Word, PDF and scanned pages
                      </li>
                      <li>
                        <CheckCircle2 size={18} />
                        Automatic scoring when an answer key is found
                      </li>
                      <li>
                        <CheckCircle2 size={18} />
                        Saved privately on your device
                      </li>
                    </ul>
                  </div>

                  <div className={styles.heroPanelWrap}>
                    <div className={styles.uploadPanel} id="upload-panel">
                      <div className={styles.panelTop}>
                        <h2>Upload your test</h2>
                        <p>.doc, .docx or .pdf</p>
                      </div>

                      {phase === "idle" && sessionBanner}

                      {phase === "parsing" && (
                        <div className={styles.parsing}>
                          <div className={styles.parsingIcon}>
                            <Loader2 size={26} className={styles.spin} />
                          </div>
                          <strong>
                            {parseProgress?.stage === "ocr"
                              ? `Running text recognition (OCR)${parseProgress.total > 1 ? ` (${parseProgress.current}/${parseProgress.total})` : ""}...`
                              : `Reading test structure${parseProgress && parseProgress.total > 1 ? ` (${parseProgress.current}/${parseProgress.total})` : ""}...`}
                          </strong>
                          <span>
                            {parseProgress?.fileName ? `${parseProgress.fileName} · ` : ""}
                            {parseProgress?.stage === "ocr"
                              ? "Extracting passages, questions, and answer keys from scanned pages."
                              : "Detecting passages, question groups, and answer keys."}
                          </span>
                          {parseProgress?.detail && (
                            <span className={styles.parsingDetail}>{parseProgress.detail}</span>
                          )}
                          <div className={styles.parsingBar}>
                            <span />
                          </div>
                          <Button
                            variant="secondary"
                            size="sm"
                            type="button"
                            className={styles.cancelParseBtn}
                            onClick={handleCancelParse}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}

                      {phase === "idle" && (
                        <>
                          <Dropzone
                            onFiles={(files) => void handleFiles(files, false)}
                            disabled={!hydrated}
                          />
                          <p className={styles.uploadNext}>
                            <strong>Next:</strong> we&apos;ll detect the passages and questions. You
                            choose up to 3 readings, then start the timed exam.
                          </p>
                          {cancelNotice && (
                            <div className={styles.cancelNotice} role="status">
                              <span>{cancelNotice}</span>
                            </div>
                          )}
                          {error && (
                            <div className={styles.error} role="alert">
                              <TriangleAlert size={17} />
                              <span>{error}</span>
                            </div>
                          )}
                        </>
                      )}

                      {phase === "loaded" && uploadedTests.length > 0 && (
                        <div className={styles.loaded}>
                          {error && (
                            <div className={styles.error} role="alert">
                              <TriangleAlert size={17} />
                              <span>{error}</span>
                            </div>
                          )}
                          {fileErrors.length > 0 && (
                            <div className={styles.error} role="alert">
                              <TriangleAlert size={17} />
                              <span>
                                {fileErrors.map((e) => `${e.fileName}: ${e.message}`).join(" · ")}
                              </span>
                              <button
                                type="button"
                                className={styles.inlineDismiss}
                                onClick={() => setFileErrors([])}
                                aria-label="Dismiss"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          )}

                          <ul className={styles.loadedList}>
                            {uploadedTests.map((test) => (
                              <li key={test.id} className={styles.loadedRow}>
                                <FileText size={18} aria-hidden="true" />
                                <div>
                                  <strong>{test.fileName}</strong>
                                  <span>
                                    {test.passages.length}{" "}
                                    {test.passages.length === 1 ? "reading" : "readings"} ·{" "}
                                    {test.totalQuestions} questions
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  className={styles.iconActionDanger}
                                  onClick={() => handleRemoveTest(test.id)}
                                  aria-label={`Remove ${test.fileName}`}
                                  title="Remove file"
                                >
                                  <X size={14} />
                                </button>
                              </li>
                            ))}
                          </ul>

                          <p className={styles.loadedSummary}>
                            {selection.length > 0
                              ? `${selection.length} of ${readingCount} readings selected`
                              : `${readingCount} readings found. None selected yet.`}
                          </p>

                          <Button
                            variant="brand"
                            size="lg"
                            className={styles.loadedCta}
                            onClick={() => setPickerOpen(true)}
                            iconLeft={<ListChecks size={17} />}
                          >
                            Choose readings (up to {MAX_PASSAGES_PER_TEST})
                          </Button>

                          <div className={styles.loadedSecondary}>
                            <label className={styles.addMoreButton}>
                              <FilePlus2 size={14} />
                              Add files
                              <input
                                type="file"
                                multiple
                                hidden
                                accept=".doc,.docx,.pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
                                onChange={(event) => {
                                  const files = Array.from(event.target.files ?? []);
                                  if (files.length) void handleFiles(files, true);
                                  event.target.value = "";
                                }}
                              />
                            </label>
                            <button className={styles.changeFile} onClick={reset} type="button">
                              <Trash2 size={13} />
                              Start over
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className={styles.howSection} id="how-it-works">
          <div className="page-shell">
            <h2>How it works</h2>
            <p className={styles.howIntro}>
              No account or install required. Your tests, answers, and history stay private on your
              device — only scanned PDF pages are sent to our server for OCR.
            </p>

            <ol className={styles.steps}>
              {STEPS.map((step, index) => (
                <li key={step.title} className={styles.step}>
                  <span className={styles.stepNumber} aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </li>
              ))}
            </ol>

            <Link className={styles.howLink} href="/practice?skill=reading">
              Open the Reading uploader
              <ArrowRight size={16} />
            </Link>
          </div>
        </section>
      </main>

      <ReadingPickerModal
        open={pickerOpen && uploadedTests.length > 0}
        tests={uploadedTests}
        selection={selection}
        timerMode={timerMode}
        customMinutes={customMinutes}
        onTimerModeChange={setTimerMode}
        onCustomMinutesChange={setCustomMinutes}
        onUpdateTest={handleUpdateTest}
        onSelectionChange={setSelection}
        onClose={() => setPickerOpen(false)}
        onStart={handleStart}
        onAddFiles={(files) => void handleFiles(files, true)}
        onRemoveTest={handleRemoveTest}
        onClearAll={reset}
        busyLabel={phase === "parsing" ? parsingLabel : null}
        onCancelBusy={handleCancelParse}
      />

      <footer className={styles.footer}>
        <div className={`page-shell ${styles.footerInner}`}>
          <div className={styles.footerTop}>
            <Logo redesign />
            <nav className={styles.footerLinks} aria-label="Footer navigation">
              <Link href="/practice">Practice</Link>
              <Link href="/history">History</Link>
              <Link href="/practice#how-it-works">How it works</Link>
            </nav>
          </div>
          <p className={styles.footerNote}>
            MOCK room is an independent, private practice tool with no ads. It is not affiliated
            with or endorsed by the IELTS partners. IELTS is a registered trade mark of its
            owners.
          </p>
        </div>
      </footer>
    </div>
  );
}
