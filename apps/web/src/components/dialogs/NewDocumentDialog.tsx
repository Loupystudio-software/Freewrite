import React, { useState } from "react";
import { X, FileText, Palette } from "lucide-react";
import type { DocumentCategory } from "@freewrite/core";
import { useDocumentStore } from "../../stores/documentStore";
import { useModalSound } from "../../features/audio/useModalSound";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { playUiSound } from "../../features/audio/uiSounds";

type Kind = "document" | "moodboard";

interface NewDocumentDialogProps {
  onClose: () => void;
}

export function NewDocumentDialog({ onClose }: NewDocumentDialogProps) {
  useModalSound();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("gdd");
  const createDocument = useDocumentStore((s) => s.createDocument);
  const createMoodboard = useMoodboardStore((s) => s.createMoodboard);
  const [kind, setKind] = useState<Kind>("document");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (kind === "moodboard") createMoodboard(title);
    else createDocument(title, category);
    playUiSound("create");
    onClose();
  };

  return (
    <div
      className="fw-modal-backdrop fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center z-50"
      onClick={onClose}
    >
      <div
        className="fw-modal-panel w-96 bg-fw-panel border border-fw-border rounded shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-fw-border">
          <div className="flex items-center gap-2 text-xs font-semibold text-fw-text uppercase tracking-wider">
            {kind === "moodboard" ? <Palette size={14} className="text-pink-400" /> : <FileText size={14} className="text-fw-accent" />}
            <span>{kind === "moodboard" ? "New Moodboard" : "New Narrative Document"}</span>
          </div>
          <button
            onClick={onClose}
            className="text-fw-muted hover:text-fw-text transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-1 rounded-md border border-fw-border bg-fw-bg p-1" role="radiogroup" aria-label="Type">
            {([
              ["document", "Document", <FileText key="d" size={13} />],
              ["moodboard", "Moodboard", <Palette key="m" size={13} />],
            ] as const).map(([k, label, icon]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => {
                  if (kind !== k) playUiSound("select");
                  setKind(k);
                }}
                className={`flex items-center justify-center gap-1.5 rounded py-1.5 transition-colors ${
                  kind === k ? "bg-fw-accent/20 text-fw-accent ring-1 ring-fw-accent/40 font-medium" : "text-fw-muted hover:text-fw-text"
                }`}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
          <div>
            <label className="block text-fw-muted mb-1">{kind === "moodboard" ? "Moodboard Title" : "Document Title"}</label>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={kind === "moodboard" ? "e.g. Harbor district, Villain look, Chapter 2 mood..." : "e.g. Chapter 1 GDD, Main Quest Script, World Lore..."}
              className="w-full bg-fw-bg border border-fw-border rounded px-2.5 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent"
            />
          </div>

          {kind === "moodboard" ? (
            <p className="text-fw-muted leading-relaxed">
              A free canvas for drawings, notes, pictures and videos, with links between them. Conversations can show it as their background.
            </p>
          ) : (
          <div>
              <label className="block text-fw-muted mb-1">Template / Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                className="w-full bg-fw-bg border border-fw-border rounded px-2.5 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent"
              >
                <option value="gdd">Game Design Document (GDD)</option>
                <option value="screenplay">Screenplay / Linear Script</option>
                <option value="lore">World & Lore Sheet</option>
                <option value="quest_brief">Quest Brief</option>
                <option value="notes">Design Notes</option>
                <option value="other">Other</option>
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-fw-border text-fw-muted hover:text-fw-text"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim()}
              className="px-3 py-1.5 rounded bg-fw-accent text-white hover:bg-fw-accent-hover disabled:opacity-50"
            >
              {kind === "moodboard" ? "Create Moodboard" : "Create Document"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
