import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  GROUP_ORDER,
  liveTool,
  useEditorToolbarStore,
  type ToolGroupId,
  type ToolItem,
  type ToolTone,
} from "../../features/toolbar/editorToolbar";
import { isMotionReduced } from "../../features/motion/motion";
import { useSettingsStore } from "../../stores/settingsStore";

/** Hover tints of an "Add" button (the Dialogue editor's colors). Literal strings for Tailwind. */
const TONE_IDLE: Record<ToolTone, string> = {
  blue: "hover:bg-blue-500/20 hover:text-blue-400 border-blue-700/40",
  purple: "hover:bg-purple-500/20 hover:text-purple-400 border-purple-700/40",
  amber: "hover:bg-amber-500/20 hover:text-amber-400 border-amber-700/40",
  yellow: "hover:bg-yellow-500/20 hover:text-yellow-400 border-yellow-700/40",
  pink: "hover:bg-pink-500/20 hover:text-pink-400 border-pink-700/40",
  sky: "hover:bg-sky-500/20 hover:text-sky-400 border-sky-700/40",
  rose: "hover:bg-rose-500/20 hover:text-rose-400 border-rose-700/40",
  emerald: "hover:bg-emerald-500/20 hover:text-emerald-400 border-emerald-700/40",
  violet: "hover:bg-violet-500/20 hover:text-violet-400 border-violet-700/40",
  teal: "hover:bg-teal-500/20 hover:text-teal-400 border-teal-700/40",
};
const TONE_ON: Record<ToolTone, string> = {
  blue: "bg-blue-500/20 text-blue-400 border-blue-500/50",
  purple: "bg-purple-500/20 text-purple-400 border-purple-500/50",
  amber: "bg-amber-500/20 text-amber-400 border-amber-500/50",
  yellow: "bg-yellow-500/20 text-yellow-400 border-yellow-500/50",
  pink: "bg-pink-500/20 text-pink-400 border-pink-500/50",
  sky: "bg-sky-500/20 text-sky-400 border-sky-500/50",
  rose: "bg-rose-500/20 text-rose-400 border-rose-500/50",
  emerald: "bg-emerald-500/20 text-emerald-400 border-emerald-500/50",
  violet: "bg-violet-500/20 text-violet-400 border-violet-500/50",
  teal: "bg-teal-500/20 text-teal-400 border-teal-500/50",
};

interface Entry {
  key: string;
  kind: "sep" | "label" | "item";
  group: ToolGroupId;
  text?: string;
  item?: ToolItem;
}

const MOVE_MS = 260;
const FADE_MS = 160;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

function flatten(groups: { id: ToolGroupId; label?: string; items: ToolItem[] }[]): Entry[] {
  const sorted = [...groups].sort((a, b) => GROUP_ORDER.indexOf(a.id) - GROUP_ORDER.indexOf(b.id));
  const out: Entry[] = [];
  for (const g of sorted) {
    if (out.length) out.push({ key: `sep:${g.id}`, kind: "sep", group: g.id });
    if (g.label) out.push({ key: `label:${g.id}:${g.label}`, kind: "label", group: g.id, text: g.label });
    for (const item of g.items) out.push({ key: `item:${item.id}`, kind: "item", group: g.id, item });
  }
  return out;
}

function buttonClass(t: ToolItem): string {
  if (t.variant === "tool") {
    return `h-7 w-7 rounded flex items-center justify-center transition-colors ${
      t.pressed ? "bg-fw-accent text-white shadow-inner" : "text-fw-text hover:bg-fw-bg"
    }`;
  }
  const look = t.tone
    ? t.pressed
      ? TONE_ON[t.tone]
      : `text-fw-text ${TONE_IDLE[t.tone]}`
    : t.pressed
    ? "bg-fw-accent/20 text-fw-accent border-fw-accent/50"
    : "text-fw-muted border-fw-border hover:text-fw-text";
  return `h-7 flex items-center gap-1.5 px-2.5 text-xs rounded border transition-colors ${look}`;
}

function EntryView({ entry }: { entry: Entry }) {
  if (entry.kind === "sep") return <div className="w-px h-5 bg-fw-border mx-1" />;
  if (entry.kind === "label") {
    return <span className="text-[11px] font-semibold text-fw-muted uppercase px-2 tracking-wider">{entry.text}</span>;
  }
  const t = entry.item!;
  if (t.render) return <>{(liveTool(t.id) ?? t).render!()}</>;
  const title = t.title ?? (t.shortcut ? `${t.label} (${t.shortcut})` : t.label);
  return (
    <button
      type="button"
      data-tool={t.id}
      disabled={t.disabled}
      aria-pressed={t.pressed === undefined ? undefined : t.pressed}
      aria-label={t.label}
      title={title}
      onClick={() => liveTool(t.id)?.onClick?.()}
      className={`${buttonClass(t)} disabled:opacity-40 disabled:pointer-events-none ${t.className ?? ""}`}
    >
      {t.icon}
      {t.variant !== "tool" && <span className="fw-tb-label">{t.label}</span>}
    </button>
  );
}

interface Ghost {
  entry: Entry;
  left: number;
  top: number;
}

/**
 * Keeps room at the right end of an editor's title bar for the docked tool
 * menu, which draws itself over this spot (locations and documents).
 */
export function ToolbarDock() {
  return <div aria-hidden="true" className="fw-etb-dock shrink-0 self-stretch" style={{ width: "var(--fw-etb-width, 0px)" }} />;
}

/**
 * The center view's tool menu (#165), drawn once for every editor at the top
 * center. On a switch between editors, the tools both share stay in place (or
 * glide to their new spot), the old editor's own tools fade out, the new
 * ones pop in, and the bar's frame resizes smoothly. Reduced motion switches
 * at once. Button names follow the top bar's Auto / Small / Full setting.
 */
export function EditorToolbar() {
  const spec = useEditorToolbarStore((s) => s.spec);
  const labels = useSettingsStore((s) => s.topBarLabels);
  const entries = useMemo(() => flatten(spec?.groups ?? []), [spec]);
  const empty = entries.length === 0;
  const docked = !!spec?.docked;

  const hostRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const prevEntries = useRef<Entry[]>(entries);
  const snapshot = useRef<{ rects: Map<string, DOMRect>; bar: DOMRect } | null>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const ghostGen = useRef(0);
  const [tooNarrow, setTooNarrow] = useState(false);

  // Read the old layout while the DOM still shows it (this render hasn't committed).
  if (prevEntries.current !== entries && !snapshot.current && barRef.current) {
    const rects = new Map<string, DOMRect>();
    els.current.forEach((el, key) => rects.set(key, el.getBoundingClientRect()));
    snapshot.current = { rects, bar: barRef.current.getBoundingClientRect() };
  }

  useLayoutEffect(() => {
    const old = snapshot.current;
    const prev = prevEntries.current;
    snapshot.current = null;
    prevEntries.current = entries;
    const bar = barRef.current;
    if (!old || !bar || prev === entries) return;
    if (isMotionReduced()) {
      setGhosts([]);
      return;
    }
    const now = bar.getBoundingClientRect();
    const keys = new Set(entries.map((e) => e.key));
    const leaving = prev.filter((e) => !keys.has(e.key) && old.rects.has(e.key));

    // Tools both editors share glide from where they were.
    let entered = 0;
    for (const e of entries) {
      const el = els.current.get(e.key);
      if (!el) continue;
      const was = old.rects.get(e.key);
      if (was) {
        const r = el.getBoundingClientRect();
        const dx = was.left - r.left;
        const dy = was.top - r.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: MOVE_MS, easing: EASE });
        }
      } else {
        el.animate(
          [
            { opacity: 0, transform: "translateY(-6px) scale(0.8)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 220, delay: (leaving.length ? 90 : 0) + Math.min(entered, 8) * 22, easing: EASE, fill: "backwards" }
        );
        entered++;
      }
    }

    // The frame resizes from its old box to the new one.
    const bg = bgRef.current;
    if (bg && old.bar.width > 0) {
      bg.animate(
        [
          { transform: `translate(${old.bar.left - now.left}px, ${old.bar.top - now.top}px)`, width: `${old.bar.width}px` },
          { transform: "none", width: `${now.width}px` },
        ],
        { duration: MOVE_MS, easing: EASE }
      );
    }

    // The old editor's own tools fade out where they stood.
    const gen = ++ghostGen.current;
    setGhosts(
      leaving.map((entry) => {
        const r = old.rects.get(entry.key)!;
        return { entry, left: r.left - now.left, top: r.top - now.top };
      })
    );
    if (leaving.length) {
      window.setTimeout(() => {
        if (ghostGen.current === gen) setGhosts([]);
      }, FADE_MS + 40);
    }
  }, [entries]);

  // Auto names: icons only when the bar can't fit in the view with its names.
  useLayoutEffect(() => {
    if (labels !== "auto") return;
    const host = hostRef.current;
    const row = rowRef.current;
    if (!host || !row) return;
    const check = () => {
      row.classList.add("fw-tb-measure", "fw-tb-notrans");
      const natural = row.scrollWidth;
      row.classList.remove("fw-tb-measure");
      void row.offsetWidth;
      row.classList.remove("fw-tb-notrans");
      // Docked in a title bar, the name and its labels need most of the room.
      const room = docked ? host.clientWidth * 0.6 : host.clientWidth - 24;
      setTooNarrow(natural > room);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(host);
    return () => observer.disconnect();
  }, [labels, entries, docked]);

  // A docked bar tells the title bar how much room to keep free (ToolbarDock).
  useLayoutEffect(() => {
    const row = rowRef.current;
    const area = hostRef.current?.parentElement;
    if (!row || !area) return;
    if (!docked) {
      area.style.removeProperty("--fw-etb-width");
      return;
    }
    const apply = () => area.style.setProperty("--fw-etb-width", `${row.offsetWidth}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(row);
    return () => observer.disconnect();
  }, [docked, entries]);

  const compact = labels === "small" || (labels === "auto" && tooNarrow);

  return (
    <div
      ref={hostRef}
      className={`fw-editor-toolbar-host pointer-events-none absolute right-0 z-20 flex ${docked ? "justify-end pr-3" : "justify-center"}`}
      style={{ top: spec?.top ?? 12, left: spec?.left ?? 0 }}
    >
      <div
        ref={barRef}
        className={`fw-editor-toolbar fw-draw-ignore relative ${empty ? "" : "pointer-events-auto"}`}
        data-empty={empty || undefined}
        data-docked={docked || undefined}
        role="toolbar"
        aria-label="Tools"
      >
        <div
          ref={bgRef}
          className="fw-etb-frame absolute left-0 top-0 h-full w-full rounded border border-fw-border bg-fw-panel/90 backdrop-blur shadow-lg"
        />
        <div ref={rowRef} className={`relative flex items-center gap-1 p-1 whitespace-nowrap ${compact ? "fw-tb-compact" : ""}`}>
          {entries.map((e) => (
            <div
              key={e.key}
              className="relative flex items-center"
              ref={(el) => {
                if (el) els.current.set(e.key, el);
                else els.current.delete(e.key);
              }}
            >
              <EntryView entry={e} />
            </div>
          ))}
        </div>
        {ghosts.length > 0 && (
          <div className={`pointer-events-none absolute inset-0 ${compact ? "fw-tb-compact" : ""}`} aria-hidden="true">
            {ghosts.map((g) => (
              <div key={g.entry.key} className="fw-etb-leave absolute flex items-center" style={{ left: g.left, top: g.top }}>
                <EntryView entry={g.entry} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
