"use client";

import { useEffect, useRef, useState } from "react";
import {
  FileText,
  LayoutPanelLeft,
  ListChecks,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Settings,
  StickyNote,
  X,
} from "lucide-react";
import { cn, formatClock } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import type {
  ExamContrast,
  ExamDisplayPreferences,
  ExamFontSize,
  TimerMode,
} from "@/lib/types";
import { DEFAULT_EXAM_PREFS } from "@/lib/exam-prefs";
import styles from "./exam.module.css";

interface ExamHeaderProps {
  fileName: string;
  remaining: number;
  timerMode: TimerMode;
  isUntimed: boolean;
  isPaused: boolean;
  isWarning: boolean;
  isCritical: boolean;
  view: "passage" | "questions";
  notesOpen: boolean;
  notesCount: number;
  prefs: ExamDisplayPreferences;
  onPrefsChange: (prefs: ExamDisplayPreferences) => void;
  onTogglePause: () => void;
  onView: (view: "passage" | "questions") => void;
  onToggleNotes: () => void;
  onSubmit: () => void;
  submitting: boolean;
}

const FONT_OPTIONS: Array<{ value: ExamFontSize; label: string }> = [
  { value: "standard", label: "Standard" },
  { value: "large", label: "Large" },
  { value: "xlarge", label: "Extra Large" },
];

const CONTRAST_OPTIONS: Array<{ value: ExamContrast; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "high_contrast_yellow", label: "Yellow on Black" },
];

export function ExamHeader({
  fileName,
  remaining,
  timerMode,
  isUntimed,
  isPaused,
  isWarning,
  isCritical,
  view,
  notesOpen,
  notesCount,
  prefs,
  onPrefsChange,
  onTogglePause,
  onView,
  onToggleNotes,
  onSubmit,
  submitting,
}: ExamHeaderProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!settingsWrapRef.current?.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen]);

  const canPause = timerMode !== "timed";
  const isDefaultPrefs =
    prefs.fontSize === DEFAULT_EXAM_PREFS.fontSize &&
    prefs.contrast === DEFAULT_EXAM_PREFS.contrast;

  return (
    <header className={cn(styles.examHeader, isCritical && styles.examHeaderCritical)}>
      <div className={styles.headerLeft}>
        <div className={styles.headerBrand}>
          <Logo compact />
        </div>

        <div className={styles.testIdentity}>
          <FileText size={15} />
          <strong>{fileName}</strong>
        </div>

        <div className={styles.viewToggle} role="group" aria-label="View mode">
          <button
            type="button"
            className={cn(view === "passage" && styles.viewToggleActive)}
            onClick={() => onView("passage")}
          >
            <LayoutPanelLeft size={14} />
            Passage
          </button>
          <button
            type="button"
            className={cn(view === "questions" && styles.viewToggleActive)}
            onClick={() => onView("questions")}
          >
            <ListChecks size={14} />
            Questions
          </button>
        </div>
      </div>

      <div className={styles.headerCenter}>
        <div className={styles.timerCluster}>
          <div
            className={cn(
              styles.timer,
              isWarning && styles.timerWarning,
              isCritical && styles.timerCritical,
              isPaused && styles.timerPaused,
            )}
            role="timer"
            aria-live={isCritical ? "assertive" : "off"}
          >
            <span>{isPaused ? "Paused" : isUntimed ? "Elapsed time" : "Time remaining"}</span>
            <strong>{formatClock(remaining)}</strong>
          </div>
          {canPause && (
            <button
              type="button"
              className={styles.pauseButton}
              onClick={onTogglePause}
              title={isPaused ? "Resume timer" : "Pause timer"}
              aria-label={isPaused ? "Resume timer" : "Pause timer"}
            >
              {isPaused ? <Play size={14} /> : <Pause size={14} />}
            </button>
          )}
        </div>
      </div>

      <div className={styles.headerRight}>
        {isWarning && !isPaused && (
          <div className={cn(styles.timeNotice, isCritical && styles.timeNoticeCritical)}>
            {isCritical ? "Under 1 minute" : "5 minutes left"}
          </div>
        )}

        <button
          type="button"
          className={cn(styles.notesHeaderButton, notesOpen && styles.notesHeaderButtonActive)}
          onClick={onToggleNotes}
          title="Notes"
          aria-label={`Open notes (${notesCount})`}
          aria-pressed={notesOpen}
        >
          <StickyNote size={15} />
          <span>Notes</span>
          {notesCount > 0 && <span className={styles.notesHeaderBadge}>{notesCount}</span>}
        </button>

        <div className={styles.settingsWrap} ref={settingsWrapRef}>
          <button
            type="button"
            className={cn(styles.settingsHeaderButton, settingsOpen && styles.notesHeaderButtonActive)}
            onClick={() => setSettingsOpen((open) => !open)}
            title="Reading display settings"
            aria-label="Open reading display settings"
            aria-expanded={settingsOpen}
            aria-haspopup="dialog"
          >
            <Settings size={15} />
            <span>Settings</span>
          </button>

          {settingsOpen && (
            <div
              className={styles.settingsPopover}
              role="dialog"
              aria-label="Reading display settings"
            >
              <div className={styles.settingsHead}>
                <strong>Display settings</strong>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close settings"
                >
                  <X size={15} />
                </button>
              </div>

              <div className={styles.settingsSection}>
                <span className={styles.settingsLabel}>Text size</span>
                <div className={styles.segmentedGroup} role="group" aria-label="Text size">
                  {FONT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={cn(
                        styles.segmentedBtn,
                        prefs.fontSize === option.value && styles.segmentedBtnActive,
                      )}
                      aria-pressed={prefs.fontSize === option.value}
                      onClick={() => onPrefsChange({ ...prefs, fontSize: option.value })}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.settingsSection}>
                <span className={styles.settingsLabel}>Contrast</span>
                <div className={styles.contrastList} role="group" aria-label="Contrast preset">
                  {CONTRAST_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={cn(
                        styles.contrastBtn,
                        styles[`preview_${option.value}`],
                        prefs.contrast === option.value && styles.contrastBtnActive,
                      )}
                      aria-pressed={prefs.contrast === option.value}
                      onClick={() => onPrefsChange({ ...prefs, contrast: option.value })}
                    >
                      <span className={styles.contrastSwatch} aria-hidden="true">
                        Aa
                      </span>
                      <span>{option.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.settingsFoot}>
                <span>Applies to Exam screen only · saved locally</span>
                <button
                  type="button"
                  className={styles.resetPrefsBtn}
                  onClick={() => onPrefsChange(DEFAULT_EXAM_PREFS)}
                  disabled={isDefaultPrefs}
                >
                  <RotateCcw size={13} />
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>

        <Button
          variant={isCritical ? "secondary" : isWarning ? "danger" : "primary"}
          size="sm"
          className={cn(styles.submitBtn, isCritical && styles.submitOnRed)}
          onClick={onSubmit}
          loading={submitting}
          iconLeft={<LogOut size={15} />}
        >
          Submit
        </Button>
      </div>
    </header>
  );
}
