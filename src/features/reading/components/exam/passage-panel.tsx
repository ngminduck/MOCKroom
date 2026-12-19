"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Eraser,
  Highlighter,
  MessageSquareText,
  StickyNote,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { HighlightNote, Passage, PassageAnnotation } from "@/lib/types";
import { clamp, cn, uid } from "@/lib/utils";
import styles from "./exam.module.css";

type Color = HighlightNote["color"];

interface ToolbarState {
  top: number;
  left: number;
}

interface ActiveHighlightToolbar {
  highlightId: string;
  noteId?: string;
  color: Color;
  top: number;
  left: number;
}

interface NoteDraft {
  mode: "new" | "edit" | "attach";
  id?: string;
  highlightId?: string;
  text: string;
  color: Color;
  top: number;
  left: number;
}

interface PassagePanelProps {
  passage: Passage;
  annotation: PassageAnnotation;
  notesOpen: boolean;
  onCloseNotes: () => void;
  onSave?: (annotation: PassageAnnotation) => void;
  readOnly?: boolean;
}

const MAX_UNDO_STEPS = 20;

const COLORS: Array<{ value: Color; label: string }> = [
  { value: "yellow", label: "Yellow" },
  { value: "green", label: "Green" },
  { value: "pink", label: "Pink" },
];

function createNote(text: string, color: Color): HighlightNote {
  return {
    id: uid("note"),
    text: text.trim(),
    color,
    createdAt: Date.now(),
  };
}

function getMarkColor(el: Element): Color {
  if (el.classList.contains("highlight-green")) return "green";
  if (el.classList.contains("highlight-pink")) return "pink";
  return "yellow";
}

function unwrapMark(mark: Element) {
  const parent = mark.parentNode;
  if (!parent) return;
  while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
  parent.removeChild(mark);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function PassagePanel({
  passage,
  annotation,
  notesOpen,
  onCloseNotes,
  onSave,
  readOnly = false,
}: PassagePanelProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const editToolbarRef = useRef<HTMLDivElement>(null);
  const noteEditorRef = useRef<HTMLDivElement>(null);
  const pendingRangeRef = useRef<Range | null>(null);
  const annotationRef = useRef(annotation);

  const [toolbar, setToolbar] = useState<ToolbarState | null>(null);
  const [activeHighlight, setActiveHighlight] = useState<ActiveHighlightToolbar | null>(null);
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const [undoStack, setUndoStack] = useState<PassageAnnotation[]>([]);

  useEffect(() => {
    annotationRef.current = annotation;
  }, [annotation]);

  useLayoutEffect(() => {
    if (contentRef.current) {
      contentRef.current.innerHTML = annotation.html;
    }
    // The panel is remounted when the passage changes; do not overwrite live edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passage.id]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        toolbarRef.current?.contains(target) ||
        editToolbarRef.current?.contains(target) ||
        noteEditorRef.current?.contains(target)
      ) {
        return;
      }
      if (target instanceof Element && target.closest("mark.passage-highlight")) {
        return;
      }
      setToolbar(null);
      setActiveHighlight(null);
      setNoteDraft(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const pushUndo = useCallback((snapshot: PassageAnnotation) => {
    setUndoStack((prev) => {
      const next = [...prev, { html: snapshot.html, notes: snapshot.notes.map((n) => ({ ...n })) }];
      return next.length > MAX_UNDO_STEPS ? next.slice(next.length - MAX_UNDO_STEPS) : next;
    });
  }, []);

  const persist = useCallback(
    (notes: HighlightNote[], previousSnapshot?: PassageAnnotation) => {
      if (readOnly || !contentRef.current || !onSave) return;
      if (previousSnapshot) {
        pushUndo(previousSnapshot);
      }
      onSave({ html: contentRef.current.innerHTML, notes });
    },
    [onSave, pushUndo, readOnly],
  );

  const handleUndo = useCallback(() => {
    if (readOnly || !onSave) return;
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const snapshot = prev[prev.length - 1];
      if (contentRef.current) {
        contentRef.current.innerHTML = snapshot.html;
      }
      onSave(snapshot);
      return prev.slice(0, -1);
    });
    setToolbar(null);
    setActiveHighlight(null);
    setNoteDraft(null);
  }, [onSave, readOnly]);

  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
        if (isEditableTarget(event.target)) return;
        if (undoStack.length === 0) return;
        event.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, readOnly, undoStack.length]);

  const positionForRect = (rect: DOMRect, preferredWidth = 256) => {
    const width = Math.min(preferredWidth, window.innerWidth - 24);
    const preferredTop = rect.top - 54;
    const fallbackTop = rect.bottom + 10;
    const top =
      preferredTop >= 62
        ? preferredTop
        : clamp(fallbackTop, 62, Math.max(62, window.innerHeight - 120));
    return {
      top,
      left: clamp(rect.left + rect.width / 2 - width / 2, 12, window.innerWidth - width - 12),
    };
  };

  const syncSelectionToolbar = () => {
    if (readOnly) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    if (!selection.toString().trim()) return;
    const range = selection.getRangeAt(0);
    if (!contentRef.current?.contains(range.commonAncestorContainer)) return;
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) return;

    pendingRangeRef.current = range.cloneRange();
    setToolbar(positionForRect(rect));
    setActiveHighlight(null);
    setNoteDraft(null);
  };

  useEffect(() => {
    if (readOnly) return;
    let timer: number | null = null;
    const onSelectionChange = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
          return;
        }
        const range = selection.getRangeAt(0);
        if (!contentRef.current?.contains(range.commonAncestorContainer)) return;
        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) return;
        pendingRangeRef.current = range.cloneRange();
        setToolbar(positionForRect(rect));
        setActiveHighlight(null);
      }, 160);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [readOnly]);

  const wrapSelection = (color: Color, note?: HighlightNote) => {
    const range = pendingRangeRef.current;
    if (!range || !contentRef.current) return null;

    const mark = document.createElement("mark");
    mark.className = `passage-highlight highlight-${color}`;
    mark.dataset.highlightId = note?.id ?? uid("hl");
    if (note) {
      mark.dataset.noteId = note.id;
      mark.title = note.text;
    }

    try {
      range.surroundContents(mark);
    } catch {
      const fragment = range.extractContents();
      mark.appendChild(fragment);
      range.insertNode(mark);
    }

    window.getSelection()?.removeAllRanges();
    pendingRangeRef.current = null;
    return mark;
  };

  const applyHighlight = (color: Color, noteText?: string) => {
    if (readOnly || !contentRef.current) return;
    const prevSnapshot: PassageAnnotation = {
      html: contentRef.current.innerHTML,
      notes: annotationRef.current.notes,
    };
    const note = noteText?.trim() ? createNote(noteText, color) : undefined;

    const mark = wrapSelection(color, note);
    if (!mark) return;

    const notes = note ? [...annotation.notes, note] : annotation.notes;
    persist(notes, prevSnapshot);
    setToolbar(null);
    setActiveHighlight(null);
    setNoteDraft(null);
  };

  const openNewNote = () => {
    if (!toolbar || readOnly) return;
    setNoteDraft({
      mode: "new",
      text: "",
      color: "yellow",
      top: toolbar.top,
      left: toolbar.left,
    });
    setToolbar(null);
  };

  const handlePassageClick = (target: EventTarget | null) => {
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) {
      return;
    }
    if (!(target instanceof Element)) return;
    const mark = target.closest("mark.passage-highlight");
    if (!mark || !contentRef.current?.contains(mark)) return;

    const noteId = mark.getAttribute("data-note-id") ?? undefined;
    const existingHighlightId = mark.getAttribute("data-highlight-id") ?? undefined;
    const highlightId = existingHighlightId ?? noteId ?? uid("hl");
    if (!existingHighlightId) {
      mark.setAttribute("data-highlight-id", highlightId);
    }

    const rect = mark.getBoundingClientRect();
    if (readOnly) {
      if (noteId) {
        const note = annotation.notes.find((item) => item.id === noteId);
        if (!note) return;
        const position = positionForRect(rect, 300);
        setNoteDraft({
          mode: "edit",
          id: note.id,
          highlightId,
          text: note.text,
          color: note.color,
          top: clamp(position.top + 52, 8, Math.max(8, window.innerHeight - 230)),
          left: position.left,
        });
      }
      return;
    }

    const position = positionForRect(rect, 268);
    setActiveHighlight({
      highlightId,
      noteId,
      color: getMarkColor(mark),
      top: position.top,
      left: position.left,
    });
    setToolbar(null);
    setNoteDraft(null);
  };

  const recolorHighlight = (highlightId: string, color: Color, noteId?: string) => {
    if (readOnly || !contentRef.current) return;
    const prevSnapshot: PassageAnnotation = {
      html: contentRef.current.innerHTML,
      notes: annotationRef.current.notes,
    };
    const marks = contentRef.current.querySelectorAll(
      `mark[data-highlight-id="${CSS.escape(highlightId)}"]`,
    );
    if (marks.length === 0) return;

    marks.forEach((mark) => {
      mark.classList.remove("highlight-yellow", "highlight-green", "highlight-pink");
      mark.classList.add(`highlight-${color}`);
    });

    const notes = noteId
      ? annotation.notes.map((n) => (n.id === noteId ? { ...n, color } : n))
      : annotation.notes;

    persist(notes, prevSnapshot);
    setActiveHighlight((current) => (current ? { ...current, color } : null));
  };

  const removeSingleHighlight = (highlightId: string, noteId?: string) => {
    if (readOnly || !contentRef.current) return;
    const prevSnapshot: PassageAnnotation = {
      html: contentRef.current.innerHTML,
      notes: annotationRef.current.notes,
    };
    const selector = noteId
      ? `mark[data-highlight-id="${CSS.escape(highlightId)}"], mark[data-note-id="${CSS.escape(noteId)}"]`
      : `mark[data-highlight-id="${CSS.escape(highlightId)}"]`;
    const marks = contentRef.current.querySelectorAll(selector);
    marks.forEach((mark) => unwrapMark(mark));
    contentRef.current.normalize();

    const notes = noteId ? annotation.notes.filter((note) => note.id !== noteId) : annotation.notes;
    persist(notes, prevSnapshot);
    setActiveHighlight(null);
    setNoteDraft(null);
  };

  const openNoteFromActiveHighlight = () => {
    if (!activeHighlight || readOnly) return;
    if (activeHighlight.noteId) {
      const note = annotation.notes.find((item) => item.id === activeHighlight.noteId);
      if (note) {
        setNoteDraft({
          mode: "edit",
          id: note.id,
          highlightId: activeHighlight.highlightId,
          text: note.text,
          color: note.color,
          top: clamp(activeHighlight.top + 52, 8, Math.max(8, window.innerHeight - 230)),
          left: clamp(activeHighlight.left, 12, Math.max(12, window.innerWidth - 312)),
        });
        setActiveHighlight(null);
        return;
      }
    }
    setNoteDraft({
      mode: "attach",
      highlightId: activeHighlight.highlightId,
      text: "",
      color: activeHighlight.color,
      top: clamp(activeHighlight.top + 52, 8, Math.max(8, window.innerHeight - 230)),
      left: clamp(activeHighlight.left, 12, Math.max(12, window.innerWidth - 312)),
    });
    setActiveHighlight(null);
  };

  const saveNoteDraft = () => {
    if (!noteDraft || readOnly || !contentRef.current) return;
    const text = noteDraft.text.trim();
    if (!text) return;

    if (noteDraft.mode === "new") {
      applyHighlight(noteDraft.color, text);
      return;
    }

    const prevSnapshot: PassageAnnotation = {
      html: contentRef.current.innerHTML,
      notes: annotationRef.current.notes,
    };

    if (noteDraft.mode === "attach" && noteDraft.highlightId) {
      const note = createNote(text, noteDraft.color);
      const marks = contentRef.current.querySelectorAll(
        `mark[data-highlight-id="${CSS.escape(noteDraft.highlightId)}"]`,
      );
      marks.forEach((mark) => {
        mark.setAttribute("data-note-id", note.id);
        mark.setAttribute("title", note.text);
      });
      persist([...annotation.notes, note], prevSnapshot);
      setNoteDraft(null);
      return;
    }

    const notes = annotation.notes.map((note) =>
      note.id === noteDraft.id ? { ...note, text, color: noteDraft.color } : note,
    );
    const marks = contentRef.current.querySelectorAll(
      `mark[data-note-id="${CSS.escape(noteDraft.id ?? "")}"]`,
    );
    marks.forEach((mark) => {
      mark.setAttribute("title", text);
      mark.classList.remove("highlight-yellow", "highlight-green", "highlight-pink");
      mark.classList.add(`highlight-${noteDraft.color}`);
    });
    persist(notes, prevSnapshot);
    setNoteDraft(null);
  };

  const deleteNote = (id: string) => {
    if (readOnly || !contentRef.current) return;
    const prevSnapshot: PassageAnnotation = {
      html: contentRef.current.innerHTML,
      notes: annotationRef.current.notes,
    };
    const marks = contentRef.current.querySelectorAll(`mark[data-note-id="${CSS.escape(id)}"]`);
    marks.forEach((mark) => unwrapMark(mark));
    contentRef.current.normalize();
    const notes = annotation.notes.filter((note) => note.id !== id);
    persist(notes, prevSnapshot);
    setNoteDraft(null);
    setActiveHighlight(null);
  };

  const resetHighlights = () => {
    if (readOnly || !contentRef.current || !onSave) return;
    const prevSnapshot: PassageAnnotation = {
      html: contentRef.current.innerHTML,
      notes: annotationRef.current.notes,
    };
    if (prevSnapshot.html === passage.html && prevSnapshot.notes.length === 0) return;
    pushUndo(prevSnapshot);
    contentRef.current.innerHTML = passage.html;
    onSave({ html: passage.html, notes: [] });
    setToolbar(null);
    setActiveHighlight(null);
    setNoteDraft(null);
  };

  const scrollToNote = (note: HighlightNote) => {
    const mark = contentRef.current?.querySelector(
      `mark[data-note-id="${CSS.escape(note.id)}"]`,
    );
    mark?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (mark) {
      const rect = mark.getBoundingClientRect();
      const position = positionForRect(rect, 300);
      setActiveHighlight(null);
      setNoteDraft({
        mode: "edit",
        id: note.id,
        highlightId: mark.getAttribute("data-highlight-id") ?? undefined,
        text: note.text,
        color: note.color,
        top: clamp(position.top + 52, 8, Math.max(8, window.innerHeight - 230)),
        left: position.left,
      });
    }
  };

  const hasContentChanges =
    annotation.notes.length > 0 || annotation.html !== passage.html;

  return (
    <section className={styles.passagePane} aria-label={`Reading Passage ${passage.number}`}>
      <div
        ref={scrollRef}
        className={styles.passageScroll}
        onScroll={() => {
          setToolbar(null);
          setActiveHighlight(null);
        }}
      >
        <div
          ref={contentRef}
          className={styles.passageContent}
          onMouseUp={syncSelectionToolbar}
          onTouchEnd={() => window.setTimeout(syncSelectionToolbar, 60)}
          onClick={(event) => handlePassageClick(event.target)}
        />
        <div className={styles.passageEnd}>
          <span>End of Reading Passage {passage.number}</span>
        </div>
      </div>

      {!readOnly && toolbar && (
        <div
          ref={toolbarRef}
          className={styles.highlightToolbar}
          style={{ top: toolbar.top, left: toolbar.left }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <span className={styles.toolbarLabel}>
            <Highlighter size={13} />
            Highlight
          </span>
          {COLORS.map((color) => (
            <button
              key={color.value}
              type="button"
              className={cn(styles.colorButton, styles[`color_${color.value}`])}
              onClick={() => applyHighlight(color.value)}
              title={color.label}
              aria-label={`Highlight ${color.label}`}
            />
          ))}
          <span className={styles.toolbarDivider} />
          <button
            type="button"
            className={styles.noteButton}
            onClick={openNewNote}
            title="Add note"
          >
            <MessageSquareText size={14} />
            Note
          </button>
          <button
            type="button"
            className={styles.toolbarClose}
            onClick={() => {
              setToolbar(null);
              window.getSelection()?.removeAllRanges();
            }}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {!readOnly && activeHighlight && (
        <div
          ref={editToolbarRef}
          className={cn(styles.highlightToolbar, styles.highlightEditToolbar)}
          style={{ top: activeHighlight.top, left: activeHighlight.left }}
          onMouseDown={(event) => event.preventDefault()}
          role="toolbar"
          aria-label="Edit highlight"
        >
          {COLORS.map((color) => (
            <button
              key={color.value}
              type="button"
              className={cn(
                styles.colorButton,
                styles[`color_${color.value}`],
                activeHighlight.color === color.value && styles.editColorActive,
              )}
              onClick={() =>
                recolorHighlight(
                  activeHighlight.highlightId,
                  color.value,
                  activeHighlight.noteId,
                )
              }
              title={`Change to ${color.label}`}
              aria-label={`Change highlight color to ${color.label}`}
              aria-pressed={activeHighlight.color === color.value}
            />
          ))}
          <span className={styles.toolbarDivider} />
          <button
            type="button"
            className={styles.noteButton}
            onClick={openNoteFromActiveHighlight}
            title={activeHighlight.noteId ? "Edit note" : "Add note"}
          >
            <MessageSquareText size={14} />
            {activeHighlight.noteId ? "Edit note" : "Add note"}
          </button>
          <button
            type="button"
            className={styles.toolbarDeleteBtn}
            onClick={() =>
              removeSingleHighlight(activeHighlight.highlightId, activeHighlight.noteId)
            }
            title="Remove highlight"
            aria-label="Remove this highlight"
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            className={styles.toolbarClose}
            onClick={() => setActiveHighlight(null)}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {noteDraft && (
        <div
          ref={noteEditorRef}
          className={styles.noteEditor}
          style={{ top: noteDraft.top, left: noteDraft.left }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setNoteDraft(null);
          }}
        >
          <div className={styles.noteEditorHead}>
            <strong>
              {readOnly
                ? "Saved note"
                : noteDraft.mode === "new" || noteDraft.mode === "attach"
                  ? "New note"
                  : "Edit note"}
            </strong>
            <button type="button" onClick={() => setNoteDraft(null)} aria-label="Close note">
              <X size={14} />
            </button>
          </div>
          {!readOnly && (
            <div className={styles.noteColors}>
              {COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  className={cn(
                    styles.noteColor,
                    styles[`color_${color.value}`],
                    noteDraft.color === color.value && styles.noteColorActive,
                  )}
                  onClick={() => setNoteDraft({ ...noteDraft, color: color.value })}
                  aria-label={`${color.label} color`}
                />
              ))}
            </div>
          )}
          <textarea
            value={noteDraft.text}
            onChange={(event) => setNoteDraft({ ...noteDraft, text: event.target.value })}
            placeholder="Write a note for the selected text..."
            rows={4}
            readOnly={readOnly}
            autoFocus={!readOnly}
          />
          <div className={styles.noteEditorActions}>
            {!readOnly && noteDraft.mode === "edit" && noteDraft.id && (
              <button
                type="button"
                className={styles.noteDelete}
                onClick={() => deleteNote(noteDraft.id!)}
                title="Delete note"
                aria-label="Delete note"
              >
                <Trash2 size={14} />
              </button>
            )}
            <button
              type="button"
              className={styles.noteCancel}
              onClick={() => setNoteDraft(null)}
            >
              {readOnly ? "Close" : "Cancel"}
            </button>
            {!readOnly && (
              <button
                type="button"
                className={styles.noteSave}
                onClick={saveNoteDraft}
                disabled={!noteDraft.text.trim()}
              >
                Save
              </button>
            )}
          </div>
        </div>
      )}

      {notesOpen && (
        <aside className={styles.notesDrawer} aria-label="Notes list">
          <div className={styles.notesHead}>
            <strong>Notes ({annotation.notes.length})</strong>
            <div className={styles.notesHeadActions}>
              {!readOnly && (
                <button
                  type="button"
                  className={styles.undoButton}
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  title="Undo last highlight change (Ctrl+Z)"
                  aria-label="Undo last highlight change"
                >
                  <Undo2 size={13} />
                  <span>Undo</span>
                </button>
              )}
              <button type="button" onClick={onCloseNotes} aria-label="Close notes drawer">
                <X size={15} />
              </button>
            </div>
          </div>
          {annotation.notes.length === 0 ? (
            <div className={styles.notesEmpty}>
              <StickyNote size={22} />
              <p>
                {readOnly
                  ? "No notes were saved for this passage."
                  : "Select text in the passage and choose Note to add one. Click any highlight to change color, add a note, or remove it."}
              </p>
            </div>
          ) : (
            <div className={styles.notesList}>
              {annotation.notes.map((note) => (
                <div key={note.id} className={styles.noteItem}>
                  <button
                    type="button"
                    className={styles.noteItemText}
                    onClick={() => scrollToNote(note)}
                  >
                    <span className={cn(styles.noteDot, styles[`color_${note.color}`])} />
                    <span>{note.text}</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className={styles.noteItemDelete}
                      onClick={() => deleteNote(note.id)}
                      aria-label="Delete note"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!readOnly && (
            <button
              type="button"
              className={styles.clearHighlights}
              onClick={resetHighlights}
              disabled={!hasContentChanges}
            >
              <Eraser size={14} />
              Clear all highlights &amp; notes
            </button>
          )}
        </aside>
      )}
    </section>
  );
}
