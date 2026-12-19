import Link from "next/link";
import { cn } from "@/lib/utils";
import styles from "./logo.module.css";

export function Logo({
  compact = false,
  allWhite = false,
  boldFont = false,
}: {
  compact?: boolean;
  allWhite?: boolean;
  boldFont?: boolean;
}) {
  const tileFill = allWhite ? "#ffffff" : "#e31837";
  const letterFill = allWhite ? "#c8102e" : "#ffffff";

  return (
    <Link
      href="/"
      className={cn(styles.logo, compact && styles.logoExam)}
      aria-label="MOCK room – Home"
    >
      <svg
        className={cn(styles.iconMark, compact && styles.iconMarkExam)}
        viewBox="0 0 512 512"
        aria-hidden="true"
      >
        <rect width="512" height="512" rx="112" ry="112" fill={tileFill} />
        <g transform="translate(256 256) scale(0.92) translate(-256 -256)">
          <path
            d="M76 364 V148 H122 L165 246 L208 148 H254 V364 H212 V230 L180 306 H150 L118 230 V364 Z"
            fill={letterFill}
          />
          <path
            fillRule="evenodd"
            d="M282 148 H362 A68 68 0 0 1 384 280 L436 364 H389 L342 284 H326 V364 H282 Z M326 190 V244 H362 A27 27 0 0 0 362 190 Z"
            fill={letterFill}
          />
        </g>
      </svg>
      <span className={cn(styles.text, "logo-text")}>
        <strong
          className={cn(
            styles.wordmark,
            compact && styles.examWordmark,
            boldFont && styles.boldWordmark,
          )}
        >
          <span className={cn(styles.ieltsMark, allWhite && styles.allWhiteMark)}>MOCK</span>
          <span
            className={cn(
              styles.labMark,
              allWhite && styles.labMarkInverted,
            )}
          >
            room
          </span>
        </strong>
      </span>
    </Link>
  );
}
