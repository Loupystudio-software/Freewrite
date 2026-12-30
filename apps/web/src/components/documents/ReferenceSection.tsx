import React, { useEffect, useRef, useState } from "react";
import type { Conversation, DocumentSection, Project } from "@freewrite/core";
import { ExternalLink, MessageSquare, Network, Palette } from "lucide-react";
import { DEFAULT_GRAPH_VIEW, filterRelationshipGraph } from "@freewrite/core";
import { RelationshipGraphCanvas } from "../relationships/RelationshipGraphCanvas";
import { PROJECT_GRAPH_ID, useRelationshipStore } from "../../stores/relationshipStore";
import { useRelationshipData } from "../../features/relationships/relationships";
import { BoardScene, boardBounds } from "../drawing/BoardBackdrop";
import type { Bounds } from "../../features/drawing/drawing";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { useConversationStore } from "../../stores/conversationStore";
import { shownActorName } from "../../features/naming/actorNames";
import { playUiSound } from "../../features/audio/uiSounds";

const PREVIEW_HEIGHT = 300;
const PAD = 24;

/** Scales canvas content (in its own coordinates) to fit the box. */
function FitView({ bounds, children }: { bounds: Bounds; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const scale = Math.min((width - PAD * 2) / bounds.width, (PREVIEW_HEIGHT - PAD * 2) / bounds.height, 1);
  const dx = (width - bounds.width * scale) / 2 - bounds.x * scale;
  const dy = (PREVIEW_HEIGHT - bounds.height * scale) / 2 - bounds.y * scale;
  return (
    <div ref={ref} className="relative overflow-hidden" style={{ height: PREVIEW_HEIGHT }}>
      <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

const ENTRY_W = 200;
const ENTRY_H = 64;

/** A conversation's graph, drawn small: entries as cards, links as lines. */
function ConversationScene({ conversation, project }: { conversation: Conversation; project: Project }) {
  const byId = new Map(conversation.entries.map((e) => [e.id, e]));
  const actor = (id: string | null) => project.actors.find((a) => a.id === id);
  return (
    <>
      <svg style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} width={1} height={1}>
        {conversation.links.map((l) => {
          if (l.destConversationId && l.destConversationId !== conversation.id) return null;
          const a = byId.get(l.sourceEntryId);
          const b = byId.get(l.destEntryId);
          if (!a || !b) return null;
          return (
            <line
              key={l.id}
              x1={a.position.x + ENTRY_W / 2}
              y1={a.position.y + ENTRY_H}
              x2={b.position.x + ENTRY_W / 2}
              y2={b.position.y}
              stroke="rgb(var(--fw-accent))"
              strokeWidth={2}
            />
          );
        })}
      </svg>
      {conversation.entries.map((e) => {
        const who = actor(e.actorId);
        const start = e.kind === "start";
        return (
          <div
            key={e.id}
            className={`absolute rounded border px-2.5 py-1.5 text-[12px] overflow-hidden ${
              start
                ? "border-green-500/60 bg-green-950/40 text-green-300 font-bold"
                : who?.isPlayer
                ? "border-purple-500/50 bg-fw-panel text-fw-text"
                : "border-blue-500/50 bg-fw-panel text-fw-text"
            }`}
            style={{ left: e.position.x, top: e.position.y, width: ENTRY_W, height: ENTRY_H }}
          >
            {start ? (
              "START"
            ) : (
              <>
                <div className="text-[10px] font-semibold text-fw-muted truncate">{who ? shownActorName(who) : (e.kind === "group" ? "Group" : "")}</div>
                <div className="line-clamp-2 leading-snug">{e.dialogueText || e.menuText || "…"}</div>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

function conversationBounds(c: Conversation): Bounds | null {
  if (!c.entries.length) return null;
  const xs = c.entries.map((e) => e.position.x);
  const ys = c.entries.map((e) => e.position.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x + ENTRY_W, height: Math.max(...ys) - y + ENTRY_H };
}

/** A GDD section showing a relationship graph: a saved one, or the whole project's. */
function RelationshipSection({
  section,
  project,
  canPick,
  onPick,
}: {
  section: DocumentSection;
  project: Project;
  canPick: boolean;
  onPick: (id: string | null) => void;
}) {
  const openGraph = useRelationshipStore((s) => s.openGraph);
  const createGraph = useRelationshipStore((s) => s.createGraph);
  const targetId = section.linkedEntityIds[0] ?? null;
  const graph = project.relationshipGraphs?.find((g) => g.id === targetId);
  const isProject = targetId === PROJECT_GRAPH_ID;
  const data = useRelationshipData(project);
  const view = graph ?? (isProject ? DEFAULT_GRAPH_VIEW : null);
  const filtered = view ? filterRelationshipGraph(data, view) : null;
  const open = () => (graph ? openGraph(graph.id) : isProject && openGraph(PROJECT_GRAPH_ID));
  const title = graph?.title ?? (isProject ? "Whole project" : null);
  return (
    <div className="m-3 rounded border border-fw-border/60 bg-fw-canvas overflow-hidden" data-relationship-section="">
      <div className="flex items-center gap-2 px-2.5 py-1.5 border-b border-fw-border/60 bg-fw-panel/60 text-[11px]">
        <Network size={12} className="text-violet-400 shrink-0" />
        {canPick ? (
          <select
            value={targetId ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__new__") onPick(createGraph(section.title || "Relationships", { open: false }));
              else onPick(v || null);
              playUiSound("click");
            }}
            className="min-w-0 flex-1 bg-fw-bg border border-fw-border rounded px-1.5 py-0.5 text-fw-text focus:outline-none focus:border-fw-accent"
          >
            <option value="">Pick a relationship graph…</option>
            <option value={PROJECT_GRAPH_ID}>Whole project</option>
            {(project.relationshipGraphs ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
            <option value="__new__">+ New relationship graph</option>
          </select>
        ) : (
          <span className="flex-1 truncate text-fw-text">{title ?? "No graph picked"}</span>
        )}
        {filtered && (
          <button
            type="button"
            onClick={open}
            className="flex items-center gap-1 rounded border border-fw-border px-1.5 py-0.5 text-fw-muted hover:text-fw-text hover:border-fw-accent"
            title="Open this graph"
          >
            <ExternalLink size={11} /> Open
          </button>
        )}
      </div>
      {filtered && filtered.nodes.length > 0 ? (
        <button type="button" className="block w-full text-left cursor-zoom-in" title="Open this graph" onDoubleClick={open}>
          <RelationshipGraphCanvas data={filtered} styles={project.relationshipStyles} focusId={view?.focusId ?? null} preview height={360} />
        </button>
      ) : (
        <div className="flex items-center justify-center text-[11px] text-fw-muted/70 italic" style={{ height: 120 }}>
          {filtered ? "No relationships to show yet." : targetId ? "That graph was deleted." : "Pick a relationship graph to show it here."}
        </div>
      )}
    </div>
  );
}

/**
 * A GDD section that shows a moodboard or a conversation (picked by id in
 * linkedEntityIds[0]), with a button to open it.
 */
export function ReferenceSection({
  section,
  project,
  canPick,
  onPick,
}: {
  section: DocumentSection;
  project: Project;
  canPick: boolean;
  onPick: (id: string | null) => void;
}) {
  if (section.type === "relationships") return <RelationshipSection section={section} project={project} canPick={canPick} onPick={onPick} />;
  return <BoardOrConversationSection section={section} project={project} canPick={canPick} onPick={onPick} />;
}

function BoardOrConversationSection({
  section,
  project,
  canPick,
  onPick,
}: {
  section: DocumentSection;
  project: Project;
  canPick: boolean;
  onPick: (id: string | null) => void;
}) {
  const openMoodboard = useMoodboardStore((s) => s.openMoodboard);
  const createMoodboard = useMoodboardStore((s) => s.createMoodboard);
  const openConversation = useConversationStore((s) => s.openConversation);
  const isBoard = section.type === "moodboard";
  const targetId = section.linkedEntityIds[0] ?? null;
  const board = isBoard ? project.moodboards?.find((b) => b.id === targetId) : undefined;
  const conv = !isBoard ? project.conversations.find((c) => c.id === targetId) : undefined;
  const bounds = board ? boardBounds(board) : conv ? conversationBounds(conv) : null;
  const noun = isBoard ? "moodboard" : "conversation";
  const options = isBoard
    ? (project.moodboards ?? []).map((b) => ({ id: b.id, label: b.title }))
    : project.conversations.map((c) => ({ id: c.id, label: c.title }));

  return (
    <div className="m-3 rounded border border-fw-border/60 bg-fw-canvas overflow-hidden">
      <div className="flex items-center gap-2 px-2.5 py-1.5 border-b border-fw-border/60 bg-fw-panel/60 text-[11px]">
        {isBoard ? <Palette size={12} className="text-pink-400 shrink-0" /> : <MessageSquare size={12} className="text-fw-accent shrink-0" />}
        {canPick ? (
          <select
            value={targetId ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__new__") onPick(createMoodboard(section.title || "Moodboard", { open: false }));
              else onPick(v || null);
              playUiSound("click");
            }}
            className="min-w-0 flex-1 bg-fw-bg border border-fw-border rounded px-1.5 py-0.5 text-fw-text focus:outline-none focus:border-fw-accent"
          >
            <option value="">Pick a {noun}…</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
            {isBoard && <option value="__new__">+ New moodboard</option>}
          </select>
        ) : (
          <span className="flex-1 truncate text-fw-text">{board?.title ?? conv?.title ?? `No ${noun} picked`}</span>
        )}
        {(board || conv) && (
          <button
            type="button"
            onClick={() => (board ? openMoodboard(board.id) : conv && openConversation(conv.id))}
            className="flex items-center gap-1 rounded border border-fw-border px-1.5 py-0.5 text-fw-muted hover:text-fw-text hover:border-fw-accent"
            title={`Open this ${noun}`}
          >
            <ExternalLink size={11} /> Open
          </button>
        )}
      </div>
      {bounds ? (
        <button
          type="button"
          className="block w-full text-left cursor-zoom-in"
          title={`Open this ${noun}`}
          onDoubleClick={() => (board ? openMoodboard(board.id) : conv && openConversation(conv.id))}
        >
          <FitView bounds={bounds}>
            {board ? <BoardScene board={board} /> : conv ? <ConversationScene conversation={conv} project={project} /> : null}
          </FitView>
        </button>
      ) : (
        <div className="flex items-center justify-center text-[11px] text-fw-muted/70 italic" style={{ height: 120 }}>
          {board || conv ? `This ${noun} is empty.` : targetId ? `That ${noun} was deleted.` : `Pick a ${noun} to show it here.`}
        </div>
      )}
    </div>
  );
}
