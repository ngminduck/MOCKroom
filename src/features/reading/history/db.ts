import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  HISTORY_DB_NAME,
  HISTORY_DB_VERSION,
  HISTORY_STORE,
  SESSION_STORE,
} from "@/lib/constants";
import type { AttemptRecord, ParsedTest } from "@/lib/types";

interface ActiveSessionRecord {
  id: string;
  test: ParsedTest;
  updatedAt: number;
}

interface ReadingHistoryDB extends DBSchema {
  attempts: {
    key: string;
    value: AttemptRecord;
    indexes: { "by-submitted": number };
  };
  active_session: {
    key: string;
    value: ActiveSessionRecord;
  };
}

const ACTIVE_TEST_ID = "current";

let dbPromise: Promise<IDBPDatabase<ReadingHistoryDB>> | null = null;

function getDb() {
  if (typeof window === "undefined") {
    throw new Error("History is only available in the browser.");
  }
  if (!dbPromise) {
    dbPromise = openDB<ReadingHistoryDB>(HISTORY_DB_NAME, HISTORY_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(HISTORY_STORE)) {
          const store = db.createObjectStore(HISTORY_STORE, { keyPath: "id" });
          store.createIndex("by-submitted", "submittedAt");
        }
        if (!db.objectStoreNames.contains(SESSION_STORE)) {
          db.createObjectStore(SESSION_STORE, { keyPath: "id" });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveAttempt(record: AttemptRecord) {
  const db = await getDb();
  await db.put(HISTORY_STORE, record);
}

export async function getAttempts() {
  const db = await getDb();
  const attempts = await db.getAllFromIndex(HISTORY_STORE, "by-submitted");
  return attempts.sort((a, b) => b.submittedAt - a.submittedAt);
}

export async function getAttempt(id: string) {
  const db = await getDb();
  return db.get(HISTORY_STORE, id);
}

export async function deleteAttempt(id: string) {
  const db = await getDb();
  await db.delete(HISTORY_STORE, id);
}

export async function clearAttempts() {
  const db = await getDb();
  await db.clear(HISTORY_STORE);
}

export async function updateAttemptReview(
  id: string,
  review: AttemptRecord["review"],
  score: number,
) {
  const db = await getDb();
  const record = await db.get(HISTORY_STORE, id);
  if (!record) return;
  record.review = review;
  record.score = score;
  await db.put(HISTORY_STORE, record);
}

export async function importAttempts(
  records: AttemptRecord[],
): Promise<{ added: number; skipped: number }> {
  const db = await getDb();
  let added = 0;
  let skipped = 0;

  for (const record of records) {
    const existing = await db.get(HISTORY_STORE, record.id);
    if (existing) {
      skipped += 1;
      continue;
    }
    await db.put(HISTORY_STORE, record);
    added += 1;
  }

  return { added, skipped };
}

export async function saveActiveSessionTest(test: ParsedTest) {
  const db = await getDb();
  await db.put(SESSION_STORE, {
    id: ACTIVE_TEST_ID,
    test,
    updatedAt: Date.now(),
  });
}

export async function loadActiveSessionTest(): Promise<ParsedTest | null> {
  const db = await getDb();
  const record = await db.get(SESSION_STORE, ACTIVE_TEST_ID);
  return record?.test ?? null;
}

export async function clearActiveSessionTest() {
  const db = await getDb();
  await db.delete(SESSION_STORE, ACTIVE_TEST_ID);
}
