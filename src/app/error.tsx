"use client";

import { useEffect } from "react";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import styles from "./status.module.css";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className={`${styles.page} ui-scope`}>
      <SiteHeader />
      <main className={styles.main}>
        <div className={styles.card}>
          <p className={styles.code}>Oops</p>
          <h1 className={styles.title}>Something went wrong</h1>
          <p className={styles.text}>
            An unexpected error interrupted this page. Your saved attempt history is stored
            locally and has not been affected.
          </p>
          <div className={styles.actions}>
            <button type="button" className={styles.action} onClick={reset}>
              Try again
            </button>
            <Link href="/" className={`${styles.action} ${styles.secondaryAction}`}>
              Back to home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
