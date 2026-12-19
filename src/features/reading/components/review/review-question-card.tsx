"use client";

import { Check, CheckCircle2, CircleHelp, Flag, MessageSquareText, X } from "lucide-react";
import type { Question, ReviewState, SelfGrade, UserAnswer } from "@/lib/types";
import { QUESTION_TYPE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { formatCorrectAnswer, getQuestionStatus } from "@/lib/scoring";
import styles from "./review.module.css";

interface ReviewQuestionCardProps {
  question: Question;
  answer: UserAnswer | undefined;
  review: ReviewState;
  autoGraded: boolean;
  flagged?: boolean;
  readOnly?: boolean;
  onGrade?: (grade: SelfGrade) => void;
  onExplanation?: (text: string) => void;
}

function answerWithOptions(question: Question, value: string) {
  const option = question.options.find(
    (item) => item.value.toLowerCase() === value.toLowerCase(),
  );
  if (!option) return value;
  if (option.label.toLowerCase() === option.text.toLowerCase()) return option.text;
  return `${option.label}. ${option.text}`;
}

function displayAnswer(question: Question, answer: UserAnswer | undefined) {
  if (Array.isArray(answer)) {
    return answer.filter(Boolean).map((value) => answerWithOptions(question, value)).join(" · ");
  }
  if (answer) return answerWithOptions(question, answer);
  return "";
}

export function ReviewQuestionCard({
  question,
  answer,
  review,
  autoGraded,
  flagged = false,
  readOnly,
  onGrade,
  onExplanation,
}: ReviewQuestionCardProps) {
  const status = getQuestionStatus(question, answer, review, autoGraded);
  const userAnswer = displayAnswer(question, answer);
  const correctAnswer = formatCorrectAnswer(question);
  const explanation = review.explanations[question.number] ?? "";
  const grade = review.grades[question.number] ?? null;

  const statusLabel =
    status === "correct"
      ? "Correct"
      : status === "incorrect"
        ? "Incorrect"
        : status === "unanswered"
          ? "Unanswered"
          : "Ungraded";

  return (
    <article className={cn(styles.reviewCard, styles[`status_${status}`])}>
      <div className={styles.reviewCardHead}>
        <span className={cn(styles.reviewNumber, styles[`number_${status}`])}>
          {question.number}
        </span>
        <div className={styles.reviewMeta}>
          <span>Passage question</span>
          <strong>{QUESTION_TYPE_LABELS[question.type]}</strong>
        </div>
        <div className={styles.reviewBadges}>
          {flagged && (
            <span className={styles.flaggedBadge}>
              <Flag size={11} fill="currentColor" />
              Flagged
            </span>
          )}
          <span className={cn(styles.statusBadge, styles[`badge_${status}`])}>
            {status === "correct" && <CheckCircle2 size={13} />}
            {status === "incorrect" && <X size={13} />}
            {status === "unanswered" && <CircleHelp size={13} />}
            {status === "ungraded" && <MessageSquareText size={13} />}
            {statusLabel}
          </span>
        </div>
      </div>

      <p className={styles.reviewPrompt}>{question.prompt}</p>

      <div className={styles.answerGrid}>
        <div className={styles.answerBox}>
          <span>Your answer</span>
          <strong className={cn(!userAnswer && styles.emptyAnswer)}>
            {userAnswer || "No answer"}
          </strong>
        </div>
        <div className={styles.answerBox}>
          <span>Answer key</span>
          <strong className={cn(!correctAnswer && styles.emptyAnswer)}>
            {correctAnswer || "Not in file"}
          </strong>
        </div>
      </div>

      {!autoGraded && !readOnly && (
        <div className={styles.gradeRow}>
          <span>Self-grade:</span>
          <button
            className={cn(styles.gradeButton, grade === "correct" && styles.gradeCorrect)}
            onClick={() => onGrade?.(grade === "correct" ? null : "correct")}
          >
            <Check size={14} strokeWidth={3} />
            Correct
          </button>
          <button
            className={cn(styles.gradeButton, grade === "incorrect" && styles.gradeIncorrect)}
            onClick={() => onGrade?.(grade === "incorrect" ? null : "incorrect")}
          >
            <X size={14} strokeWidth={3} />
            Incorrect
          </button>
          {grade && (
            <button className={styles.clearGrade} onClick={() => onGrade?.(null)}>
              Clear
            </button>
          )}
        </div>
      )}

      {question.officialExplanation && (
        <div className={styles.officialExplanation}>
          <span>Explanation from file</span>
          <p>{question.officialExplanation}</p>
        </div>
      )}

      <div className={styles.explanationBox}>
        <label htmlFor={`explanation-${question.id}`}>
          <MessageSquareText size={14} />
          Your notes &amp; explanation
        </label>
        <textarea
          id={`explanation-${question.id}`}
          value={explanation}
          onChange={(event) => onExplanation?.(event.target.value)}
          readOnly={readOnly}
          placeholder="Why is this answer right or wrong? Add notes for later review..."
          rows={2}
        />
      </div>
    </article>
  );
}
