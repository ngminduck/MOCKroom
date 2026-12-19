"use client";

import { useEffect, useRef, useState } from "react";
import type { TimerMode } from "@/lib/types";

interface UseExamTimerOptions {
  startedAt: number | null;
  durationSeconds: number;
  timerMode: TimerMode;
  isPaused: boolean;
  accumulatedElapsedSeconds: number;
  active: boolean;
  onExpire: () => void;
}

export function useExamTimer({
  startedAt,
  durationSeconds,
  timerMode,
  isPaused,
  accumulatedElapsedSeconds,
  active,
  onExpire,
}: UseExamTimerOptions) {
  const [now, setNow] = useState(() => Date.now());
  const expiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  const ticking = active && !isPaused && Boolean(startedAt);

  useEffect(() => {
    if (!ticking) return;
    const tick = () => {
      const current = Date.now();
      setNow((previous) =>
        Math.floor(current / 1000) === Math.floor(previous / 1000) ? previous : current,
      );
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [ticking]);

  useEffect(() => {
    const onVisibility = () => setNow(Date.now());
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const liveDelta =
    startedAt && !isPaused ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const elapsed = accumulatedElapsedSeconds + liveDelta;
  const isUntimed = timerMode === "untimed" || durationSeconds <= 0;
  const remaining = isUntimed ? elapsed : Math.max(0, durationSeconds - elapsed);

  useEffect(() => {
    if (!active || isPaused || isUntimed || !startedAt) return;
    if (remaining > 0) {
      expiredRef.current = false;
      return;
    }
    if (!expiredRef.current) {
      expiredRef.current = true;
      onExpireRef.current();
    }
  }, [active, isPaused, isUntimed, remaining, startedAt]);

  return {
    remaining,
    elapsed,
    isUntimed,
    isWarning: !isUntimed && remaining <= 5 * 60,
    isCritical: !isUntimed && remaining < 60,
  };
}
