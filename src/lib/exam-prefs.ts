import { EXAM_PREFS_KEY } from "@/lib/constants";
import type { ExamContrast, ExamDisplayPreferences, ExamFontSize } from "@/lib/types";

export const DEFAULT_EXAM_PREFS: ExamDisplayPreferences = {
  fontSize: "standard",
  contrast: "light",
};

const VALID_FONTS = new Set<ExamFontSize>(["standard", "large", "xlarge"]);
const VALID_CONTRASTS = new Set<ExamContrast>(["light", "dark", "high_contrast_yellow"]);

export function loadExamPrefs(): ExamDisplayPreferences {
  if (typeof window === "undefined") return DEFAULT_EXAM_PREFS;
  try {
    const raw = window.localStorage.getItem(EXAM_PREFS_KEY);
    if (!raw) return DEFAULT_EXAM_PREFS;
    const parsed = JSON.parse(raw) as Partial<ExamDisplayPreferences>;
    return {
      fontSize:
        parsed.fontSize && VALID_FONTS.has(parsed.fontSize)
          ? parsed.fontSize
          : DEFAULT_EXAM_PREFS.fontSize,
      contrast:
        parsed.contrast && VALID_CONTRASTS.has(parsed.contrast)
          ? parsed.contrast
          : DEFAULT_EXAM_PREFS.contrast,
    };
  } catch {
    return DEFAULT_EXAM_PREFS;
  }
}

export function saveExamPrefs(prefs: ExamDisplayPreferences) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EXAM_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage access errors.
  }
}
