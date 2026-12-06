import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";

export interface NameOption {
  /** Value stored in the row (for variables, the DS4U table index). */
  value: string;
  /** Display name; "." splits it into submenus (Global.Temperature). */
  label: string;
}

interface MenuNode {
  segment: string;
  path: string;
  option?: NameOption;
  children: MenuNode[];
}

function buildTree(options: NameOption[], nested: boolean): MenuNode {
  const root: MenuNode = { segment: "", path: "", children: [] };
  for (const opt of options) {
    const parts = nested ? opt.label.split(".").filter(Boolean) : [];
    if (parts.length === 0) parts.push(opt.label || opt.value);
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      let group = node.children.find((c) => c.segment === parts[i] && !c.option);
      if (!group) {
        group = { segment: parts[i], path: parts.slice(0, i + 1).join("."), children: [] };
        node.children.push(group);
      }
      node = group;
    }
    node.children.push({ segment: parts[parts.length - 1], path: opt.label, option: opt, children: [] });
  }
  return root;
}

function findNode(root: MenuNode, path: string): MenuNode {
  if (!path) return root;
  let node = root;
  for (const part of path.split(".")) {
    const next = node.children.find((c) => c.segment === part && !c.option);
    if (!next) return root;
    node = next;
  }
  return node;
}

interface NamePickerProps {
  value: string;
  options: NameOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  /** Split dotted labels into submenus (variables, functions). */
  nested?: boolean;
  /** Show only the last dotted segment on the button (functions). */
  leafLabel?: boolean;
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
  leafLabel = false,
  create,
}: NamePickerProps) {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState("");
  const [rect, setRect] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");
  const tree = useMemo(
    () => buildTree(options, nested),
    [options, nested]
  );
  const current = options.find((o) => o.value === value);

  const openMenu = () => {
    const label = current?.label ?? "";
    const parent = nested && label.includes(".") ? label.slice(0, label.lastIndexOf(".")) : "";
    setPath(parent);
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

  const level = findNode(tree, path);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const inField = (e.target as HTMLElement).closest("input, select");
    if (inField && e.key !== "Escape") return;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("button") ?? []);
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
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if ((e.key === "ArrowLeft" || e.key === "Backspace") && path) {
      e.preventDefault();
      setPath(path.includes(".") ? path.slice(0, path.lastIndexOf(".")) : "");
    }
  };

  const width = Math.max(rect?.width ?? 160, 170);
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
          {(leafLabel && current ? current.label.split(".").pop() : current?.label) ?? (value || placeholder)}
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
            {path && (
              <button
                type="button"
                role="menuitem"
                onClick={() => setPath(path.includes(".") ? path.slice(0, path.lastIndexOf(".")) : "")}
                className="w-full flex items-center gap-1 px-2 py-1 text-fw-muted hover:bg-fw-surface focus:bg-fw-surface focus:outline-none border-b border-fw-border mb-1"
              >
                <ChevronLeft size={11} /> {path}
              </button>
            )}
            {level.children.length === 0 && <div className="px-2 py-1 text-fw-muted italic">Nothing defined yet</div>}
            {level.children.map((node) =>
              !node.option ? (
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
                  key={`o:${node.option!.value}`}
                  type="button"
                  role="menuitem"
                  data-current={node.option!.value === value ? "" : undefined}
                  onClick={() => {
                    onChange(node.option!.value);
                    setOpen(false);
                    buttonRef.current?.focus();
                  }}
                  className={`w-full text-left px-2 py-1 truncate hover:bg-fw-surface focus:bg-fw-surface focus:outline-none ${
                    node.option!.value === value ? "text-fw-accent font-semibold" : "text-fw-text"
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
                    setCreating(path ? `${path}.` : "");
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
                      placeholder="Name (dots make groups)"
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
