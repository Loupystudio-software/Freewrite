import { useEffect, useRef, useState } from "react";
import { FolderOpen, FileAudio, X } from "lucide-react";
import { useSettingsStore } from "../../stores/settingsStore";
import { confirmAction, toast } from "../../stores/feedbackStore";
import { prepareSoundPack, previewSoundTheme } from "../../features/audio/uiSounds";
import {
  importSoundPack,
  MAX_SAMPLE_BYTES,
  useSoundPackStore,
} from "../../features/audio/soundPacks";
import { useShallow } from "zustand/react/shallow";

/**
 * Sound packs (audio files) under the synth theme picker: one card per pack,
 * and buttons to import a folder or a few files as a new pack.
 */
export function SoundPackPicker() {
  const s = useSettingsStore();
  const { packs, load, remove } = useSoundPackStore(
    useShallow((s) => ({ packs: s.packs, load: s.load, remove: s.remove }))
  );
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    // Folder picking is non-standard, so React doesn't know the attribute.
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, []);

  const onPicked = async (input: HTMLInputElement | null) => {
    const files = Array.from(input?.files ?? []);
    if (input) input.value = "";
    if (files.length === 0) return;
    setBusy(true);
    try {
      const { pack, sounds, skipped } = await importSoundPack(
        files,
        `Custom pack ${packs.filter((p) => !p.builtin).length + 1}`
      );
      if (!pack) {
        toast(
          "No sounds found. Name the files after the sounds they replace, like click.wav or create.ogg.",
          "warning"
        );
        return;
      }
      s.setSoundTheme(pack.id);
      prepareSoundPack(pack);
      const note = skipped.length ? `, ${skipped.length} file${skipped.length > 1 ? "s" : ""} skipped` : "";
      toast(`Imported "${pack.label}": ${sounds} sound${sounds > 1 ? "s" : ""}${note}.`, "success");
      setTimeout(() => previewSoundTheme(pack.id), 300);
    } catch {
      toast("Couldn't save the sound pack.", "error");
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async (id: string, label: string) => {
    const ok = await confirmAction({
      title: "Remove sound pack",
      message: `Remove "${label}" from this computer? Its files are deleted from Freewrite.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    if (s.soundTheme === id) s.setSoundTheme("modern");
    await remove(id);
  };

  const buttonClass =
    "flex items-center gap-1 px-2 py-1 rounded border border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-text transition-colors disabled:opacity-40";

  return (
    <div className="mt-2">
      {packs.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5 mb-2" role="radiogroup" aria-label="Sound packs">
          {packs.map((pack) => {
            const active = s.soundTheme === pack.id;
            return (
              <div key={pack.id} className="relative group">
                <button
                  role="radio"
                  aria-checked={active}
                  data-sound="off"
                  disabled={!s.soundEnabled}
                  onClick={() => {
                    s.setSoundTheme(pack.id);
                    previewSoundTheme(pack.id);
                  }}
                  className={`w-full text-left px-2 py-1.5 rounded border transition-colors disabled:opacity-40 ${
                    active
                      ? "border-fw-accent bg-fw-accent/15"
                      : "border-fw-border hover:border-fw-text bg-fw-panel/60"
                  }`}
                >
                  <div className="text-xs font-medium text-fw-text truncate pr-4">{pack.label}</div>
                  <div className="text-[10px] text-fw-muted leading-snug mt-0.5">{pack.description}</div>
                </button>
                {!pack.builtin && (
                  <button
                    onClick={() => onRemove(pack.id, pack.label)}
                    title="Remove this sound pack"
                    aria-label={`Remove ${pack.label}`}
                    className="absolute top-1 right-1 p-0.5 rounded text-fw-muted hover:text-fw-error opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] text-fw-muted leading-snug">
          Sound packs use your own audio files, named after the sound they replace (click.wav, create.ogg,
          type-2.mp3…). Missing sounds use Modern. Up to {MAX_SAMPLE_BYTES / 1024 / 1024} MB per file.
        </div>
        <div className="flex gap-1 shrink-0">
          <button
            disabled={busy}
            onClick={() => folderInput.current?.click()}
            className={buttonClass}
            title="Import a folder of sound files as a pack"
          >
            <FolderOpen size={10} /> Folder
          </button>
          <button
            disabled={busy}
            onClick={() => filesInput.current?.click()}
            className={buttonClass}
            title="Import sound files as a pack"
          >
            <FileAudio size={10} /> Files
          </button>
        </div>
      </div>
      <input
        ref={folderInput}
        type="file"
        multiple
        hidden
        data-testid="sound-pack-folder"
        onChange={(e) => onPicked(e.currentTarget)}
      />
      <input
        ref={filesInput}
        type="file"
        multiple
        hidden
        accept="audio/*,.json"
        data-testid="sound-pack-files"
        onChange={(e) => onPicked(e.currentTarget)}
      />
    </div>
  );
}
