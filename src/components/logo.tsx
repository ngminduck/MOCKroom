import Link from "next/link";
import { cn } from "@/lib/utils";
import styles from "./logo.module.css";

export function Logo({
  compact = false,
  allWhite = false,
  boldFont = false,
  redesign = false,
}: {
  compact?: boolean;
  allWhite?: boolean;
  boldFont?: boolean;
  redesign?: boolean;
}) {
  return (
    <Link
      href="/"
      className={cn(styles.logo, compact && styles.logoExam, redesign && styles.redesign)}
      aria-label="MOCK room – Home"
    >
      <span className={cn(styles.text, "logo-text")}>
        <strong
          className={cn(
            styles.wordmark,
            compact && styles.examWordmark,
            boldFont && styles.boldWordmark,
          )}
        >
          <span className={cn(styles.ieltsMark, allWhite && styles.allWhiteMark)}>MOCK</span>{" "}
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
