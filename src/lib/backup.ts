import type { AttemptRecord, HistoryBackupEnvelope } from "@/lib/types";

export function createBackupEnvelope(attempts: AttemptRecord[]): HistoryBackupEnvelope {
  return {
    app: "mock-room",
    version: 1,
    exportedAt: Date.now(),
    attempts,
  };
}

function isValidAttempt(value: unknown): value is AttemptRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<AttemptRecord>;
  return (
    typeof record.id === "string" &&
    record.id.trim().length > 0 &&
    typeof record.fileName === "string" &&
    typeof record.submittedAt === "number" &&
    Number.isFinite(record.submittedAt) &&
    typeof record.score === "number" &&
    Number.isFinite(record.score) &&
    typeof record.totalQuestions === "number" &&
    Number.isFinite(record.totalQuestions) &&
    Array.isArray(record.selectedPassageIds) &&
    typeof record.test === "object" &&
    record.test !== null &&
    Array.isArray(record.test.passages) &&
    typeof record.answers === "object" &&
    record.answers !== null &&
    typeof record.review === "object" &&
    record.review !== null
  );
}

export function parseBackupEnvelope(rawText: string):
  | { ok: true; envelope: HistoryBackupEnvelope }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "Invalid backup format." };
  }

  const candidate = parsed as Partial<HistoryBackupEnvelope>;
  if (candidate.app !== "mock-room" || candidate.version !== 1 || !Array.isArray(candidate.attempts)) {
    return {
      ok: false,
      error: "This file is not a valid MOCK room history backup (version 1).",
    };
  }

  const validAttempts = candidate.attempts.filter(isValidAttempt);
  if (candidate.attempts.length > 0 && validAttempts.length === 0) {
    return {
      ok: false,
      error: "No valid test attempts were found inside this backup file.",
    };
  }

  return {
    ok: true,
    envelope: {
      app: "mock-room",
      version: 1,
      exportedAt: typeof candidate.exportedAt === "number" ? candidate.exportedAt : Date.now(),
      attempts: validAttempts,
    },
  };
}
