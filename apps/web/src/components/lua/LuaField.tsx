import { useMemo, useState } from "react";
import { checkLuaSyntax } from "@freewrite/core";
import { AlertCircle, MoreHorizontal } from "lucide-react";
import { playUiSound } from "../../features/audio/uiSounds";
import { LuaWizard, type LuaFieldKind } from "./LuaWizard";

interface LuaFieldProps {
  kind: LuaFieldKind;
  /** Label content (icon + text) shown above the field. */
  label: React.ReactNode;
  /** Plain-text name for screen readers. */
  name: string;
  hint?: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  readOnly?: boolean;
  className?: string;
}

/**
 * A Lua text field with a "…" button that switches it into point-and-click
 * mode (rows of dropdowns), DS4U style. Typed Lua is checked as you type.
 */
export function LuaField({ kind, label, name, hint, value, onChange, placeholder, multiline, readOnly, className = "" }: LuaFieldProps) {
  const [wizard, setWizard] = useState(false);
  const syntax = useMemo(() => checkLuaSyntax(value, kind), [value, kind]);

  const open = () => {
    playUiSound("foldOpen");
    setWizard(true);
  };
  const close = () => {
    playUiSound("foldClose");
    setWizard(false);
  };

  const inputClass = `w-full font-mono bg-fw-bg border rounded px-2 py-1 text-xs text-fw-text focus:outline-none ${
    syntax.ok ? "border-fw-border focus:border-fw-accent" : "border-fw-error/70 focus:border-fw-error"
  } ${className}`;

  return (
    <div>
      <div className="text-fw-muted mb-1 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1">{label}</span>
        <span className="flex items-center gap-1.5 min-w-0">
          {hint && !wizard && <span className="text-[10px] text-fw-muted font-normal truncate">{hint}</span>}
          <button
            type="button"
            data-sound="off"
            disabled={readOnly}
            onClick={() => (wizard ? close() : open())}
            aria-pressed={wizard}
            aria-label={wizard ? `Close point-and-click editor for ${name}` : `Edit ${name} with point-and-click`}
            title={wizard ? "Back to typing Lua (discards unapplied changes)" : "Point-and-click mode"}
            className={`shrink-0 px-1 rounded border transition-colors disabled:opacity-40 ${
              wizard
                ? "border-fw-accent bg-fw-accent/20 text-fw-accent"
                : "border-fw-border bg-fw-bg text-fw-muted hover:text-fw-accent hover:border-fw-accent/60"
            }`}
          >
            <MoreHorizontal size={12} />
          </button>
        </span>
      </div>

      {wizard ? (
        <LuaWizard
          kind={kind}
          label={name}
          value={value}
          onRevert={close}
          onApply={(lua) => {
            onChange(lua);
            playUiSound("success");
            setWizard(false);
          }}
        />
      ) : (
        <>
          {multiline ? (
            <textarea
              rows={2}
              aria-label={name}
              aria-invalid={!syntax.ok}
              value={value}
              readOnly={readOnly}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              spellCheck={false}
              className={`${inputClass} resize-y`}
            />
          ) : (
            <input
              type="text"
              aria-label={name}
              aria-invalid={!syntax.ok}
              value={value}
              readOnly={readOnly}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              spellCheck={false}
              className={inputClass}
            />
          )}
          {!syntax.ok && (
            <div className="mt-0.5 flex items-start gap-1 text-[10px] text-fw-error" role="status">
              <AlertCircle size={11} className="shrink-0 mt-px" />
              <span>
                Lua error{(syntax.line ?? 1) > 1 ? ` on line ${syntax.line}` : ""}: {syntax.error}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
