/**
 * Keyboard helpers for Markdown textareas: Enter continues a list, a to-do or
 * a table, Tab / Shift+Tab indent or outdent list items. The pure functions
 * work on (text, selection) and return the edit to apply, so they can be
 * tested without a DOM.
 */
import type React from "react";

export interface MarkdownEdit {
  /** Range of the current text to replace. */
  start: number;
  end: number;
  /** Text to put there. */
  text: string;
  /** Caret position once applied, in the new text. */
  caret: number;
  /** Optional selection end once applied (for multi-line indent). */
  caretEnd?: number;
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?/;
const INDENT = "  ";

function lineBounds(text: string, pos: number): { start: number; end: number } {
  const start = text.lastIndexOf("\n", pos - 1) + 1;
  const nl = text.indexOf("\n", pos);
  return { start, end: nl === -1 ? text.length : nl };
}

function tableCells(line: string): string[] | null {
  const t = line.trim();
  if (!t.startsWith("|") || t.length < 2) return null;
  return t.replace(/^\|/, "").replace(/\|$/, "").split("|");
}

const isTableSeparator = (line: string) => /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes("-");

/**
 * What Enter should do at `selStart..selEnd`, or null to let the textarea
 * insert a plain line break.
 */
export function markdownEnterEdit(text: string, selStart: number, selEnd: number): MarkdownEdit | null {
  if (selStart !== selEnd) return null;
  const { start: ls, end: le } = lineBounds(text, selStart);
  const line = text.slice(ls, le);

  // Table row: add an empty row with the same number of columns below.
  const cells = tableCells(line);
  if (cells) {
    // An empty row ends the table: clear it and leave the caret on a blank line.
    if (!isTableSeparator(line) && cells.every((c) => !c.trim())) {
      const prev = text.lastIndexOf("\n", ls - 2) + 1;
      const isOnlyRow = ls === 0 || !tableCells(text.slice(prev, ls - 1));
      if (!isOnlyRow) return { start: ls, end: le, text: "", caret: ls };
      return null;
    }
    // On the header row, the new row goes after the separator line.
    let at = le;
    const nextEnd = le < text.length ? lineBounds(text, le + 1).end : -1;
    if (nextEnd !== -1 && isTableSeparator(text.slice(le + 1, nextEnd)) && !isTableSeparator(line)) at = nextEnd;
    const indent = line.match(/^\s*/)?.[0] ?? "";
    const row = `${indent}|${cells.map(() => "  ").join("|")}|`;
    return { start: at, end: at, text: `\n${row}`, caret: at + 1 + indent.length + 2 };
  }

  const m = line.match(LIST_RE);
  if (!m) return null;
  const [marker, indent, bullet, gap, todo] = m;
  const caretInLine = selStart - ls;
  if (caretInLine < marker.length) return null; // caret inside the marker: plain newline

  // Enter on an empty item ends the list (or steps out one level).
  if (!line.slice(marker.length).trim()) {
    if (indent.length > 0) {
      const outdented = indent.slice(Math.min(INDENT.length, indent.length)) + line.slice(indent.length);
      const shift = line.length - outdented.length;
      return { start: ls, end: le, text: outdented, caret: Math.max(ls, selStart - shift) };
    }
    return { start: ls, end: le, text: "", caret: ls };
  }

  let nextBullet = bullet;
  const num = bullet.match(/^(\d+)([.)])$/);
  if (num) nextBullet = `${Number(num[1]) + 1}${num[2]}`;
  const prefix = `${indent}${nextBullet}${gap}${todo ? "[ ] " : ""}`;
  const after = text.slice(selStart, le);
  // Splitting mid-item moves the rest (trimmed at the split) to the new item.
  const insert = `\n${prefix}${after.replace(/^\s+/, "")}`;
  return { start: selStart, end: le, text: insert, caret: selStart + 1 + prefix.length };
}

/**
 * What Tab / Shift+Tab should do: indent or outdent the list items in the
 * selection by two spaces. Null when the selection touches no list item, so
 * Tab keeps moving focus elsewhere.
 */
export function markdownIndentEdit(
  text: string,
  selStart: number,
  selEnd: number,
  outdent: boolean
): MarkdownEdit | null {
  const first = lineBounds(text, selStart).start;
  const last = lineBounds(text, Math.max(selStart, selEnd - (selEnd > selStart && text[selEnd - 1] === "\n" ? 1 : 0))).end;
  const lines = text.slice(first, last).split("\n");
  if (!lines.some((l) => LIST_RE.test(l))) return null;
  let startShift = 0;
  let total = 0;
  const out = lines.map((l, idx) => {
    if (!LIST_RE.test(l)) return l;
    let next: string;
    if (outdent) {
      const lead = l.match(/^ */)?.[0].length ?? 0;
      const tab = l.startsWith("\t");
      next = tab ? l.slice(1) : l.slice(Math.min(lead, INDENT.length));
    } else next = INDENT + l;
    const d = next.length - l.length;
    if (idx === 0) startShift = d;
    total += d;
    return next;
  });
  const replaced = out.join("\n");
  if (replaced === text.slice(first, last)) return null;
  const caret = Math.max(first, selStart + startShift);
  return { start: first, end: last, text: replaced, caret, caretEnd: Math.max(caret, selEnd + total) };
}

/** Applies an edit to a textarea through the browser so Ctrl+Z undoes it and onChange fires. */
export function applyTextareaEdit(el: HTMLTextAreaElement, edit: MarkdownEdit): void {
  el.focus();
  el.setSelectionRange(edit.start, edit.end);
  let done = edit.start === edit.end && !edit.text;
  if (!done) {
    try {
      done = edit.text
        ? document.execCommand("insertText", false, edit.text)
        : document.execCommand("delete", false);
    } catch {
      done = false;
    }
  }
  if (!done) {
    // No execCommand (or it refused): set the value and tell React about it.
    const value = el.value;
    const next = value.slice(0, edit.start) + edit.text + value.slice(edit.end);
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.setSelectionRange(edit.caret, edit.caretEnd ?? edit.caret);
}

/**
 * onKeyDown helper for Markdown textareas. Returns true when it handled the
 * key (the default action is then prevented).
 */
export function handleMarkdownKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>): boolean {
  if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return false;
  const el = e.currentTarget;
  let edit: MarkdownEdit | null = null;
  if (e.key === "Enter" && !e.shiftKey) edit = markdownEnterEdit(el.value, el.selectionStart, el.selectionEnd);
  else if (e.key === "Tab") edit = markdownIndentEdit(el.value, el.selectionStart, el.selectionEnd, e.shiftKey);
  if (!edit) return false;
  e.preventDefault();
  applyTextareaEdit(el, edit);
  return true;
}
