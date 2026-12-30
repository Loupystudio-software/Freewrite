import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { buildPathTree, findGroup, leafName, parentPath, type PathNode } from "../../features/naming/pathTree";

export interface NameOption {
  /** Value stored in the row (for variables, the DS4U table index). */
  value: string;
  /** Display name; the separator splits it into submenus (Global.Temperature). */
  label: string;
  /** Never split into submenus, whatever the label holds ("(None)"). */
  flat?: boolean;
  /** Shown but can't be picked. */
  disabled?: boolean;
}

type MenuNode = PathNode<NameOption>;

interface NamePickerProps {
  value: string;
  options: NameOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  /** Split labels into submenus on the separator (variables, functions, conversations). */
  nested?: boolean;
  /** What splits labels into submenus: "." (Lua names, default) or "/" (conversations). */
  separator?: string;
  /** Show only the last segment on the button (functions, actors, quests). */
  leafLabel?: boolean;
  /** Adds a search box that finds names inside closed submenus. Typing anywhere in the menu starts it. */
  searchable?: boolean;
  /** Minimum menu width in pixels (default 170). */
  menuWidth?: number;
  /** Offers a "New …" entry that creates an option from typed text. */
  create?: {
    label: string;
    /** Extra control shown next to the name input, e.g. a type select. */
    extra?: React.ReactNode;
    onCreate: (name: string) => string | null;
  };
}

/**
 * A dropdown whose dotted entries open as submenus, like the DS4U wizard:
 * "Global.Temperature" shows up as "Global ›" then "Temperature". Submenus
 * drill down in place so the menu fits the narrow inspector.
 */
export function NamePicker({
  value,
  options,
  onChange,
  placeholder = "Choose…",
  ariaLabel,
  className = "",
  nested = false,
  separator = ".",
  leafLabel = false,
  searchable = false,
  menuWidth = 170,
  create,
}: NamePickerProps) {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState("");
  const [query, setQuery] = useState("");
  const [rect, setRect] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");
  const tree = useMemo(
    () => buildPathTree(options, (o) => o.label || o.value, separator, (o) => nested && !o.flat),
    [options, nested, separator]
  );
  const current = options.find((o) => o.value === value);

  const openMenu = () => {
    setQuery("");
    setPath(nested && current && !current.flat ? parentPath(current.label, separator) : "");
    setRect(buttonRef.current?.getBoundingClientRect() ?? null);
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>("[data-current], button")?.focus();
  }, [open, path]);

  useEffect(() => {
    if (!open) setCreating(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !buttonRef.current?.contains(e.target as Node)) setOpen(false);
    };
    // Follow the button when the inspector scrolls; close once it leaves view.
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      const r = buttonRef.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) setOpen(false);
      else setRect(r);
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  const level = findGroup(tree, path, separator);
  // Search results are a flat list of full names, whatever submenu is open.
  const q = query.trim().toLowerCase();
  const rows: MenuNode[] = q
    ? options
        .filter((o) => (o.label || o.value).toLowerCase().includes(q))
        .map((o) => ({ segment: o.label || o.value, path: o.label || o.value, item: o, children: [] }))
    : level.children;
  const pick = (value: string) => {
    onChange(value);
    setOpen(false);
    buttonRef.current?.focus();
  };
  const up = () => setPath(parentPath(path, separator));

  const onMenuKey = (e: React.KeyboardEvent) => {
    const inSearch = e.target === searchRef.current;
    const inField = (e.target as HTMLElement).closest("input, select");
    if (inSearch && e.key === "Enter") {
      e.preventDefault();
      const first = q ? rows.find((n) => n.item && !n.item.disabled) : undefined;
      if (first) pick(first.item!.value);
      return;
    }
    if (inField && e.key !== "Escape" && !(inSearch && (e.key === "ArrowDown" || e.key === "ArrowUp"))) return;
    if (searchable && !inField && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // The letter itself lands in the box, which has focus by then.
      e.stopPropagation(); // not an editor shortcut
      searchRef.current?.focus();
      return;
    }
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []);
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setCreating(null);
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(Math.max(idx, 0) - 1 + items.length) % items.length]?.focus();
    } else if ((e.key === "ArrowLeft" || e.key === "Backspace") && path && !q) {
      e.preventDefault();
      up();
    }
  };

  const width = Math.max(rect?.width ?? 160, menuWidth);
  const left = rect ? Math.min(rect.left, window.innerWidth - width - 8) : 0;
  const below = rect ? window.innerHeight - rect.bottom > 240 : true;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={current?.label ?? value}
        onClick={() => (open ? setOpen(false) : openMenu())}
        className={`flex items-center justify-between gap-1 min-w-0 bg-fw-bg border border-fw-border rounded px-1.5 py-0.5 text-[11px] text-left hover:border-fw-accent/60 focus:outline-none focus:border-fw-accent ${className}`}
      >
        <span className={`truncate ${current || value ? "text-fw-text" : "text-fw-muted"}`}>
          {(leafLabel && current && !current.flat ? leafName(current.label, separator) : current?.label) ?? (value || placeholder)}
        </span>
        <ChevronDown size={11} className="shrink-0 text-fw-muted" />
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={ariaLabel}
            onKeyDown={onMenuKey}
            style={{
              position: "fixed",
              left,
              width,
              ...(below ? { top: rect.bottom + 2 } : { bottom: window.innerHeight - rect.top + 2 }),
            }}
            className="fw-pop-in z-[200] max-h-60 overflow-y-auto bg-fw-panel border border-fw-border rounded shadow-xl py-1 text-[11px]"
          >
            {searchable && (
              <div className="sticky -top-1 -mt-1 mb-1 z-10 bg-fw-panel border-b border-fw-border p-1">
                <Search size={11} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fw-muted pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  aria-label={`Search: ${ariaLabel}`}
                  placeholder="Search…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full bg-fw-bg border border-fw-border rounded pl-5 pr-1.5 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent"
                />
              </div>
            )}
            {path && !q && (
              <button
                type="button"
                role="menuitem"
                onClick={up}
                className="w-full flex items-center gap-1 px-2 py-1 text-fw-muted hover:bg-fw-surface focus:bg-fw-surface focus:outline-none border-b border-fw-border mb-1"
              >
                <ChevronLeft size={11} /> {path}
              </button>
            )}
            {rows.length === 0 && <div className="px-2 py-1 text-fw-muted italic">{q ? "No match" : "Nothing defined yet"}</div>}
            {rows.map((node) =>
              !node.item ? (
                <button
                  key={`g:${node.path}`}
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  onClick={() => setPath(node.path)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") {
                      e.preventDefault();
                      setPath(node.path);
                    }
                  }}
                  className="w-full flex items-center justify-between px-2 py-1 text-fw-text hover:bg-fw-surface focus:bg-fw-surface focus:outline-none"
                >
                  <span className="truncate">{node.segment}</span>
                  <ChevronRight size={11} className="text-fw-muted" />
                </button>
              ) : (
                <button
                  key={`o:${node.item!.value}`}
                  type="button"
                  role="menuitem"
                  data-current={node.item!.value === value ? "" : undefined}
                  disabled={node.item!.disabled}
                  title={q ? node.path : undefined}
                  onClick={() => pick(node.item!.value)}
                  className={`w-full text-left px-2 py-1 truncate hover:bg-fw-surface focus:bg-fw-surface focus:outline-none disabled:opacity-40 disabled:pointer-events-none ${
                    node.item!.value === value ? "text-fw-accent font-semibold" : "text-fw-text"
                  }`}
                >
                  {node.segment}
                </button>
              )
            )}
            {create &&
              (creating === null ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreating(path ? `${path}${separator}` : "");
                    setCreateError("");
                  }}
                  className="w-full flex items-center gap-1 px-2 py-1 mt-1 border-t border-fw-border text-fw-accent hover:bg-fw-surface focus:bg-fw-surface focus:outline-none"
                >
                  <Plus size={11} /> {create.label}
                </button>
              ) : (
                <form
                  className="fw-lua-row-in mt-1 border-t border-fw-border px-1.5 pt-1.5 pb-0.5 space-y-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const created = create.onCreate(creating.trim());
                    if (!created) {
                      setCreateError("That name is empty or already used.");
                      return;
                    }
                    onChange(created);
                    setCreating(null);
                    setOpen(false);
                    buttonRef.current?.focus();
                  }}
                >
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      aria-label={create.label}
                      value={creating}
                      placeholder={separator === "." ? "Name (dots make groups)" : `Name (${separator} makes groups)`}
                      onChange={(e) => {
                        setCreating(e.target.value);
                        setCreateError("");
                      }}
                      className="min-w-0 flex-1 bg-fw-bg border border-fw-border rounded px-1.5 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent"
                    />
                    {create.extra}
                  </div>
                  {createError && <div className="text-[10px] text-fw-error">{createError}</div>}
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setCreating(null)}
                      className="px-1.5 py-0.5 rounded border border-fw-border bg-fw-bg text-fw-text hover:bg-fw-surface"
                    >
                      Cancel
                    </button>
                    <button type="submit" className="px-1.5 py-0.5 rounded bg-fw-accent text-white hover:bg-fw-accent-hover">
                      Create
                    </button>
                  </div>
                </form>
              ))}
          </div>,
          document.body
        )}
    </>
  );
}
