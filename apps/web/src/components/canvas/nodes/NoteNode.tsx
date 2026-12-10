import React, { useState, useContext, useRef } from "react";
import { createPortal } from "react-dom";
import { ReadOnlyContext } from "../../../features/collaboration/roles";
import { type NodeProps } from "@xyflow/react";
import type { Note } from "@freewrite/core";
import { AtSign, StickyNote } from "lucide-react";
import { useConversationStore } from "../../../stores/conversationStore";
import { useProjectStore } from "../../../stores/projectStore";
import { MarkdownRenderer } from "../../documents/markdownRenderer";
import { EntityReferenceModal } from "../../documents/EntityReferenceModal";
import { openEntityLink } from "../../documents/entityLinks";
import { toggleTodoLine } from "../../../features/richtext/markdownInline";
import { handleMarkdownKeyDown } from "../../../features/richtext/markdownEditing";

/** A note for the team, in Markdown with entity links like documents (#73). Never exported. */
export function NoteNodeComponent({ data, selected }: NodeProps) {
  const node = (data as { coreNode: Note }).coreNode;
  const updateNote = useConversationStore((s) => s.updateNote);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const readOnly = useContext(ReadOnlyContext);
  const project = useProjectStore((s) => s.project);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  /** Stop editing when focus leaves the note, not when it moves from the text to the title. */
  const endEditing = (e: React.FocusEvent) => {
    if (!boxRef.current?.contains(e.relatedTarget as globalThis.Node | null)) setEditing(false);
  };
  const title = node?.title?.trim() ?? "";
  /** Caret when the link picker opened, so the link goes where the writer was. */
  const caret = useRef<{ start: number; end: number } | null>(null);

  const insertLink = (token: string) => {
    const text = node?.text || "";
    const { start, end } = caret.current ?? { start: text.length, end: text.length };
    updateNote(node.id, { text: text.slice(0, start) + token + text.slice(end) });
    setPicking(false);
    setEditing(true);
    const at = start + token.length;
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(at, at);
    });
  };

  return (
    <div
      ref={boxRef}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly) setEditing(true);
      }}
      className={`min-w-[180px] max-w-[260px] rounded border bg-[var(--fw-node-comment)] p-2.5 text-xs text-fw-text transition-all ${
        selected ? "border-yellow-400 ring-2 ring-yellow-400/40" : "border-yellow-600/50 shadow-sm"
      }`}
    >
      <div className="flex items-center gap-1.5 font-semibold text-yellow-500/90 border-b border-yellow-500/20 pb-1 mb-1.5">
        <StickyNote size={12} className="shrink-0" />
        {editing ? (
          <input
            value={node?.title ?? ""}
            onChange={(e) => updateNote(node.id, { title: e.target.value })}
            onBlur={endEditing}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
              if (e.key === "Enter") textareaRef.current?.focus();
              e.stopPropagation();
            }}
            placeholder="Note title (optional)"
            className="nodrag min-w-0 flex-1 bg-transparent font-semibold text-yellow-400 placeholder:font-normal placeholder:text-yellow-500/40 focus:outline-none"
          />
        ) : (
          <span className="min-w-0 truncate" title={title || undefined}>
            {title || "Note"}
          </span>
        )}
      </div>

      {editing ? (
        <>
          <textarea
            ref={textareaRef}
            autoFocus
            rows={4}
            value={node?.text || ""}
            onChange={(e) => updateNote(node.id, { text: e.target.value })}
            onBlur={endEditing}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
              else handleMarkdownKeyDown(e);
              e.stopPropagation();
            }}
            className="nodrag nowheel w-full bg-[var(--fw-node-comment-input)] border border-yellow-500/50 rounded p-1.5 text-[11px] text-yellow-100 focus:outline-none resize-y leading-relaxed"
            placeholder="Write a note... (Markdown)"
          />
          <div className="mt-1 flex items-center justify-between text-[9px] text-yellow-500/60">
            <span>**bold**, [link](url), - [ ] to-do, image/video URLs</span>
            <button
              type="button"
              // Keep the textarea's caret: pick before it blurs.
              onMouseDown={(e) => {
                e.preventDefault();
                const el = textareaRef.current;
                caret.current = el ? { start: el.selectionStart, end: el.selectionEnd } : null;
                setPicking(true);
              }}
              className="nodrag flex items-center gap-0.5 rounded border border-yellow-500/40 px-1 py-0.5 text-yellow-400/90 hover:bg-yellow-500/15"
              title="Link an actor, conversation, entry, location, quest or variable"
            >
              <AtSign size={9} /> Link
            </button>
          </div>
        </>
      ) : node?.text?.trim() && project ? (
        <div className="fw-note-markdown text-[11px] text-yellow-100/80 leading-relaxed break-words">
          <MarkdownRenderer
            content={node.text}
            project={project}
            onEntityClick={openEntityLink}
            onToggleTodo={
              readOnly
                ? undefined
                : (line) => {
                    const text = toggleTodoLine(node.text, line);
                    if (text !== node.text) updateNote(node.id, { text });
                  }
            }
          />
        </div>
      ) : (
        <div className="text-[11px] text-yellow-100/80 italic leading-relaxed whitespace-pre-wrap break-words">
          {node?.text || "Empty note"}
        </div>
      )}

      {picking &&
        project &&
        createPortal(
          <EntityReferenceModal project={project} onSelect={insertLink} onClose={() => setPicking(false)} />,
          document.body
        )}
    </div>
  );
}
