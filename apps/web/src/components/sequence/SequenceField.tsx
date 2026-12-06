import { useMemo, useState } from "react";
import { appendSequence, checkSequence, generateSequence, type SequenceRow } from "@freewrite/core";
import { MoreHorizontal } from "lucide-react";
import { playUiSound } from "../../features/audio/uiSounds";
import { NamePicker } from "../lua/NamePicker";
import { SequenceIssues, SequenceWizard } from "./SequenceWizard";
import { needsParams, sequenceMenu, useSequenceCatalog } from "./sequenceCatalog";

interface SequenceFieldProps {
  label: React.ReactNode;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

const AUDIO_FILE = /\.(wav|mp3|ogg|aif|aiff|flac|m4a)$/i;

/** Resources path of a dropped file: its name without the extension. */
function clipName(file: string): string {
  return file.replace(/\.[^.]+$/, "");
}

/**
 * A DS4U sequence field: typed text checked as you type, the DS4U insert
 * menu (shortcuts, Continue, drag-n-drop helpers, every command), and a "…"
 * button for point-and-click mode, like the Lua fields.
 */
export function SequenceField({ label, name, value, onChange, placeholder }: SequenceFieldProps) {
  const cat = useSequenceCatalog();
  const [wizard, setWizard] = useState(false);
  const [queued, setQueued] = useState<{ n: number; rows: SequenceRow[] } | null>(null);
  const [dropping, setDropping] = useState(false);
  const menu = useMemo(() => sequenceMenu(cat), [cat]);
  const check = useMemo(
    () => checkSequence(value, cat.commands, cat.shortcuts.map((s) => s.name)),
    [value, cat.commands, cat.shortcuts]
  );

  const open = (rows?: SequenceRow[]) => {
    playUiSound("foldOpen");
    if (rows) setQueued({ n: Date.now(), rows });
    setWizard(true);
  };
  const close = () => {
    playUiSound("foldClose");
    setQueued(null);
    setWizard(false);
  };

  const insert = (rows: SequenceRow[]) => {
    // Rows with blanks to fill go through the point-and-click editor.
    if (wizard) setQueued({ n: Date.now(), rows });
    else if (rows.some((r) => needsParams(r, cat.commands))) open(rows);
    else {
      onChange(appendSequence(value, generateSequence(rows, cat.commands)));
      playUiSound("create");
    }
  };

  const onDrop = (e: React.DragEvent) => {
    setDropping(false);
    const files = Array.from(e.dataTransfer.files ?? []).filter((f) => AUDIO_FILE.test(f.name));
    if (files.length === 0) return;
    e.preventDefault();
    insert([{ kind: "command", name: "AudioWait", args: files.map((f) => clipName(f.name)), required: false, at: { kind: "start" }, send: "" }]);
  };

  const errorish = !check.ok;

  return (
    <div>
      <div className="text-fw-muted mb-1 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1">{label}</span>
        <span className="flex items-center gap-1.5 min-w-0">
          <NamePicker
            ariaLabel={`Insert into ${name}`}
            className="!py-0 !text-[10px] text-fw-muted"
            nested
            separator="/"
            menuWidth={280}
            value=""
            placeholder="Insert…"
            options={menu}
            onChange={(v) => {
              const item = menu.find((m) => m.value === v);
              if (item?.href) window.open(item.href, "_blank", "noopener");
              else if (item?.rows) insert(item.rows);
            }}
          />
          <button
            type="button"
            data-sound="off"
            onClick={() => (wizard ? close() : open())}
            aria-pressed={wizard}
            aria-label={wizard ? `Close point-and-click editor for ${name}` : `Edit ${name} with point-and-click`}
            title={wizard ? "Back to typing (discards unapplied changes)" : "Point-and-click mode"}
            className={`shrink-0 px-1 rounded border transition-colors ${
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
        <SequenceWizard
          label={name}
          value={value}
          cat={cat}
          queued={queued}
          onRevert={close}
          onApply={(seq) => {
            onChange(seq);
            playUiSound("success");
            setQueued(null);
            setWizard(false);
          }}
        />
      ) : (
        <>
          <textarea
            rows={value.includes("\n") ? Math.min(6, value.split("\n").length) : 1}
            aria-label={name}
            aria-invalid={errorish}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onDragOver={(e) => {
              if (Array.from(e.dataTransfer.items ?? []).some((i) => i.kind === "file")) {
                e.preventDefault();
                setDropping(true);
              }
            }}
            onDragLeave={() => setDropping(false)}
            onDrop={onDrop}
            placeholder={placeholder}
            spellCheck={false}
            title="Drop audio files here to play them with AudioWait()"
            className={`w-full font-mono bg-fw-bg border rounded px-2 py-1 text-xs text-fw-text focus:outline-none resize-y ${
              dropping
                ? "border-fw-accent"
                : errorish
                  ? "border-fw-error/70 focus:border-fw-error"
                  : "border-fw-border focus:border-fw-accent"
            }`}
          />
          <SequenceIssues issues={check.issues} />
        </>
      )}
    </div>
  );
}
