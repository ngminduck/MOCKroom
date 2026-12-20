import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import styles from "./status.module.css";

export default function NotFound() {
  return (
    <div className={`${styles.page} ui-scope`}>
      <SiteHeader />
      <main className={styles.main}>
        <div className={styles.card}>
          <p className={styles.code}>404</p>
          <h1 className={styles.title}>Page not found</h1>
          <p className={styles.text}>
            The page you are looking for does not exist or has moved. Head back to the home
            page or start a new reading practice session.
          </p>
          <div className={styles.actions}>
            <Link href="/" className={styles.action}>
              Back to home
            </Link>
            <Link href="/practice" className={`${styles.action} ${styles.secondaryAction}`}>
              Start practising
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
