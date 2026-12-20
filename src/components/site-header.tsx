"use client";

import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, ChevronDown, History, Menu, MoveRight, PenLine, X } from "lucide-react";
import { Logo } from "@/components/logo";
import { useExamStore } from "@/features/reading/store/exam-store";
import { cn } from "@/lib/utils";
import styles from "./site-header.module.css";

export function SiteHeader({
  active,
}: {
  active?: "home" | "practice" | "history";
}) {
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobilePracticeOpen, setMobilePracticeOpen] = useState(true);
  const closeTimeoutRef = useRef<number | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const frameRef = useRef<number | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });

  const hasActiveExam = useExamStore(
    (state) => state.hydrated && Boolean(state.test) && !state.submittedAt,
  );
  const ctaHref = hasActiveExam ? "/exam" : "/practice?skill=reading";
  const ctaLabel = hasActiveExam ? "Resume test" : "Start Practicing";

  const handleHeaderMouseMove = (event: ReactMouseEvent<HTMLElement>) => {
    pointerRef.current = { x: event.clientX, y: event.clientY };
    if (frameRef.current !== null) return;

    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      const el = headerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${pointerRef.current.x - rect.left}px`);
      el.style.setProperty("--my", `${pointerRef.current.y - rect.top}px`);
      el.style.setProperty("--mouse-opacity", "1");
    });
  };

  const handleHeaderMouseLeave = () => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const el = headerRef.current;
    if (!el) return;
    el.style.setProperty("--mouse-opacity", "0");
  };

  const openPracticeMenu = () => {
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    setPracticeOpen(true);
  };

  const scheduleClosePracticeMenu = () => {
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
    }
    closeTimeoutRef.current = window.setTimeout(() => {
      setPracticeOpen(false);
    }, 120);
  };

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
      }
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!practiceOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPracticeOpen(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setPracticeOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [practiceOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };
    const handleResize = () => {
      if (window.innerWidth > 768) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [mobileMenuOpen]);

  return (
    <header
      ref={headerRef}
      className={styles.header}
      onMouseMove={handleHeaderMouseMove}
      onMouseLeave={handleHeaderMouseLeave}
    >
      <div className={cn("page-shell", styles.inner)}>
        <Logo allWhite boldFont />

        <nav className={styles.nav} aria-label="Primary navigation">
          <div
            ref={dropdownRef}
            className={styles.navItemWrap}
            onMouseEnter={openPracticeMenu}
            onMouseLeave={scheduleClosePracticeMenu}
          >
            <div
              className={cn(
                styles.dropdownTriggerRow,
                practiceOpen && styles.dropdownTriggerRowOpen,
              )}
            >
              <Link
                href="/practice"
                className={cn(
                  styles.link,
                  active === "practice" && styles.active,
                  practiceOpen && styles.linkOpen,
                )}
                onFocus={openPracticeMenu}
                onClick={() => setPracticeOpen(false)}
              >
                <span>Practice</span>
              </Link>
              <button
                type="button"
                className={cn(styles.chevronButton, practiceOpen && styles.chevronButtonOpen)}
                aria-label="Toggle Practice menu"
                aria-expanded={practiceOpen}
                aria-haspopup="true"
                onClick={() => setPracticeOpen((open) => !open)}
              >
                <ChevronDown size={16} strokeWidth={2.4} />
              </button>
            </div>

            {practiceOpen && (
              <div
                className={styles.dropdownPanel}
                role="menu"
                aria-label="Practice skills"
                onMouseEnter={openPracticeMenu}
                onMouseLeave={scheduleClosePracticeMenu}
              >
                <Link
                  href="/practice?skill=reading"
                  className={styles.dropdownItem}
                  role="menuitem"
                  onClick={() => setPracticeOpen(false)}
                >
                  <span className={styles.dropdownIcon}>
                    <BookOpenCheck size={17} strokeWidth={2} />
                  </span>
                  <span className={styles.dropdownCopy}>
                    <strong className={styles.dropdownTitle}>Reading</strong>
                    <span className={styles.dropdownDesc}>
                      Upload Word or PDF tests and take a timed reading exam.
                    </span>
                  </span>
                  <MoveRight size={17} className={styles.dropdownArrow} aria-hidden="true" />
                </Link>

                <div
                  className={cn(styles.dropdownItem, styles.dropdownItemDisabled)}
                  role="menuitem"
                  aria-disabled="true"
                >
                  <span className={cn(styles.dropdownIcon, styles.dropdownIconMuted)}>
                    <PenLine size={17} strokeWidth={2} />
                  </span>
                  <span className={styles.dropdownCopy}>
                    <strong className={styles.dropdownTitleRow}>
                      <span>Writing</span>
                      <span className={styles.comingSoonText}>Coming soon</span>
                    </strong>
                    <span className={styles.dropdownDesc}>
                      Task 1 &amp; Task 2 timed practice is in development.
                    </span>
                  </span>
                </div>
              </div>
            )}
          </div>

          <Link href="/history" className={cn(styles.link, active === "history" && styles.active)}>
            History
          </Link>
        </nav>

        <div className={styles.ctaWrap}>
          <Link href={ctaHref} className={styles.ctaButton}>
            <span>{ctaLabel}</span>
            <MoveRight size={22} strokeWidth={2.2} className={styles.ctaArrow} aria-hidden="true" />
          </Link>
        </div>

        <button
          type="button"
          className={styles.mobileMenuToggle}
          aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-site-drawer"
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          {mobileMenuOpen ? <X size={24} strokeWidth={2.2} /> : <Menu size={24} strokeWidth={2.2} />}
        </button>
      </div>

      {mobileMenuOpen && (
        <>
          <div
            className={styles.mobileBackdrop}
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
          />
          <nav
            id="mobile-site-drawer"
            className={styles.mobileDrawer}
            aria-label="Mobile navigation"
          >
            <div className="page-shell">
              <div className={styles.mobileSection}>
                <div className={styles.mobileGroupHeader}>
                  <Link
                    href="/practice"
                    className={cn(
                      styles.mobilePrimaryLink,
                      active === "practice" && styles.mobileLinkActive,
                    )}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <span>Practice</span>
                  </Link>
                  <button
                    type="button"
                    className={cn(
                      styles.mobileAccordionBtn,
                      mobilePracticeOpen && styles.mobileAccordionBtnOpen,
                    )}
                    aria-label="Toggle Practice skills"
                    aria-expanded={mobilePracticeOpen}
                    onClick={() => setMobilePracticeOpen((open) => !open)}
                  >
                    <ChevronDown size={19} strokeWidth={2.2} />
                  </button>
                </div>

                {mobilePracticeOpen && (
                  <div className={styles.mobileSubList}>
                    <Link
                      href="/practice?skill=reading"
                      className={styles.mobileSubItem}
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <span className={styles.dropdownIcon}>
                        <BookOpenCheck size={17} strokeWidth={2} />
                      </span>
                      <span className={styles.dropdownCopy}>
                        <strong className={styles.dropdownTitle}>Reading</strong>
                        <span className={styles.dropdownDesc}>
                          Upload Word or PDF tests and take a timed reading exam.
                        </span>
                      </span>
                      <MoveRight size={17} className={styles.dropdownArrow} aria-hidden="true" />
                    </Link>

                    <div
                      className={cn(styles.mobileSubItem, styles.dropdownItemDisabled)}
                      aria-disabled="true"
                    >
                      <span className={cn(styles.dropdownIcon, styles.dropdownIconMuted)}>
                        <PenLine size={17} strokeWidth={2} />
                      </span>
                      <span className={styles.dropdownCopy}>
                        <strong className={styles.dropdownTitleRow}>
                          <span>Writing</span>
                          <span className={styles.comingSoonText}>Coming soon</span>
                        </strong>
                        <span className={styles.dropdownDesc}>
                          Task 1 &amp; Task 2 timed practice is in development.
                        </span>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className={styles.mobileSection}>
                <Link
                  href="/history"
                  className={cn(
                    styles.mobilePrimaryLink,
                    active === "history" && styles.mobileLinkActive,
                  )}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <span className={styles.mobileLinkWithIcon}>
                    <History size={18} strokeWidth={2} />
                    <span>History</span>
                  </span>
                </Link>
              </div>

              <div className={styles.mobileCtaSection}>
                <Link
                  href={ctaHref}
                  className={styles.mobileCtaButton}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <span>{ctaLabel}</span>
                  <MoveRight size={20} strokeWidth={2.2} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </nav>
        </>
      )}
    </header>
  );
}
