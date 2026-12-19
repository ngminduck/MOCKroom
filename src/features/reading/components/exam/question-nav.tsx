"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Flag } from "lucide-react";
import type { Passage, UserAnswer } from "@/lib/types";
import { cn, isAnswered } from "@/lib/utils";
import styles from "./exam.module.css";

interface QuestionNavProps {
  passages: Passage[];
  answers: Record<number, UserAnswer>;
  flaggedQuestions: Record<number, boolean>;
  activeQuestion: number;
  activePassageId: string;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (questionNumber: number) => void;
  onPassage: (passageId: string) => void;
}

export function QuestionNav({
  passages,
  answers,
  flaggedQuestions,
  activeQuestion,
  activePassageId,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onSelect,
  onPassage,
}: QuestionNavProps) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = trackRef.current?.querySelector<HTMLElement>(
      `[data-question="${activeQuestion}"]`,
    );
    target?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [activeQuestion, activePassageId]);

  return (
    <nav className={styles.questionNav} aria-label="Part and question navigation">
      <div className={styles.navTrack} ref={trackRef}>
        {passages.map((passage) => {
          const questions = passage.groups.flatMap((group) => group.questions);
          const answeredCount = questions.filter((question) =>
            isAnswered(answers[question.number]),
          ).length;
          const flaggedCount = questions.filter((question) =>
            Boolean(flaggedQuestions[question.number]),
          ).length;
          const isActive = activePassageId === passage.id;

          if (!isActive) {
            return (
              <button
                key={passage.id}
                type="button"
                className={styles.navPartInactive}
                onClick={() => onPassage(passage.id)}
                aria-label={`Switch to Part ${passage.number}: ${answeredCount} of ${questions.length} answered${flaggedCount ? `, ${flaggedCount} flagged` : ""}`}
              >
                <strong className={styles.navPartTitle}>Part {passage.number} :</strong>
                <em className={styles.navPartCount}>
                  {answeredCount} of {questions.length}
                  {flaggedCount > 0 ? ` · ${flaggedCount} flagged` : " questions"}
                </em>
              </button>
            );
          }

          return (
            <div
              key={passage.id}
              className={styles.navPartActive}
              role="group"
              aria-label={`Part ${passage.number}`}
            >
              <strong className={styles.navPartTitle}>Part {passage.number}</strong>
              <div className={styles.navButtons}>
                {questions.map((question) => {
                  const done = isAnswered(answers[question.number]);
                  const current = activeQuestion === question.number;
                  const flagged = Boolean(flaggedQuestions[question.number]);
                  return (
                    <button
                      key={question.id}
                      type="button"
                      data-question={question.number}
                      className={cn(
                        styles.navButton,
                        done && styles.navButtonDone,
                        current && styles.navButtonCurrent,
                        flagged && styles.navButtonFlagged,
                      )}
                      onClick={() => onSelect(question.number)}
                      aria-label={`Part ${passage.number}, question ${question.number}${done ? ", answered" : ", unanswered"}${flagged ? ", flagged for review" : ""}`}
                      aria-current={current ? "step" : undefined}
                    >
                      {question.number}
                      {flagged && (
                        <span className={styles.navFlagDot} aria-hidden="true">
                          <Flag size={8} fill="currentColor" strokeWidth={2.5} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className={styles.navStepControls}>
        <button
          type="button"
          className={styles.navStepBtn}
          onClick={onPrev}
          disabled={!canPrev}
          aria-label="Previous question"
          title="Previous question (←)"
        >
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          className={styles.navStepBtn}
          onClick={onNext}
          disabled={!canNext}
          aria-label="Next question"
          title="Next question (→)"
        >
          <ChevronRight size={18} />
        </button>
      </div>
    </nav>
  );
}
