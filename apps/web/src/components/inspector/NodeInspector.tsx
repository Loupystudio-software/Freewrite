import React from "react";
import {
  type Conversation,
  type CustomField,
  type CustomFieldType,
  type Entry,
  type FalseConditionAction,
  type Note,
  type Frame,
} from "@freewrite/core";
import { useConversationStore } from "../../stores/conversationStore";
import { useProjectStore } from "../../stores/projectStore";
import { LuaField } from "../lua/LuaField";
import { SequenceField } from "../sequence/SequenceField";
import { FRAME_COLORS, frameRgb } from "../canvas/nodes/FrameNode";
import { Trash2, Code, Film, Plus, FileText, Sparkles, ArrowRight, Info, Link2 } from "lucide-react";
import { LinkTargetPicker, defaultTarget, type LinkTarget } from "./LinkTargetPicker";
import { EntityPicker, actorOptions } from "../naming/EntityPicker";
import { shownActorName } from "../../features/naming/actorNames";
import { toast } from "../../stores/feedbackStore";
import { useShallow } from "zustand/react/shallow";

const input =
  "w-full bg-fw-bg border border-fw-border rounded px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent";

/** Short text for an entry, used in link lists and pickers. */
export function entryLabel(e: Entry | undefined, max = 40): string {
  if (!e) return "(missing)";
  if (e.kind === "start") return "START";
  const text = e.menuText || e.dialogueText || e.description || (e.kind === "group" ? "Group" : e.script ? "Script only" : "Empty entry");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * One form for every DS4U dialogue entry. START only offers what DS4U
 * keeps on entry 0 (conditions, script, sequence); groups have no lines.
 */
export function NodeInspector({ node, conversation }: { node: Entry; conversation: Conversation }) {
  const { updateNode, removeNode, setSelectedConnectionId } = useConversationStore(
    useShallow((s) => ({ updateNode: s.updateNode, removeNode: s.removeNode, setSelectedConnectionId: s.setSelectedConnectionId }))
  );
  const project = useProjectStore((s) => s.project);
  const isStart = node.kind === "start";
  const isGroup = node.kind === "group";
  const spoken = !isStart && !isGroup;

  const convActor = project?.actors.find((a) => a.id === conversation.actorId);
  const conversationActor = convActor ? shownActorName(convActor) : conversation.actorId ? "?" : null;
  const fields = node.fields ?? [];
  const setFields = (next: CustomField[]) => updateNode(node.id, { fields: next });
  const outgoing = conversation.links.filter((l) => l.sourceEntryId === node.id);
  const target = (destConv: string | null, destEntry: string) => {
    const conv = destConv ? project?.conversations.find((c) => c.id === destConv) : conversation;
    const e = conv?.entries.find((x) => x.id === destEntry);
    if (conv && conv.id !== conversation.id) return e?.kind === "start" ? `${conv.title} (START)` : `${conv.title}: ${entryLabel(e, 28)}`;
    return entryLabel(e);
  };

  const [linking, setLinking] = React.useState(false);
  const insertTag = (tag: string) => updateNode(node.id, { dialogueText: (node.dialogueText || "") + tag });

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
      <div className="flex items-center justify-between pb-2 border-b border-fw-border">
        <div>
          <span className="text-[10px] uppercase font-bold text-fw-muted tracking-wider">Dialogue entry</span>
          <div className="text-sm font-semibold text-fw-text flex items-center gap-1.5">
            {isStart ? "START" : isGroup ? "Group" : "Entry"}
            <span className="font-mono text-[11px] text-amber-400">#{node.externalId ?? (isStart ? 0 : "auto")}</span>
          </div>
        </div>
        {!isStart && (
          <button
            onClick={() => removeNode(node.id)}
            className="p-1.5 text-fw-muted hover:text-fw-error hover:bg-fw-bg rounded transition-colors"
            title="Delete entry (Del)"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>

      {isStart && (
        <div className="flex gap-1.5 text-[10px] text-fw-muted bg-fw-bg/60 border border-dashed border-fw-border rounded p-2 leading-relaxed">
          <Info size={12} className="shrink-0 mt-px" />
          <span>Every conversation begins here (DS4U entry 0). Its condition decides whether the conversation can start.</span>
        </div>
      )}
      {isGroup && (
        <div className="flex gap-1.5 text-[10px] text-fw-muted bg-fw-bg/60 border border-dashed border-fw-border rounded p-2 leading-relaxed">
          <Info size={12} className="shrink-0 mt-px" />
          <span>A group is never shown. It runs its script and passes on to its links when its condition is true.</span>
        </div>
      )}

      {!isStart && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-fw-muted block mb-1">Actor (speaker)</label>
            <EntityPicker
              ariaLabel="Actor (speaker)"
              value={node.actorId || ""}
              options={[{ value: "", label: `Conversation actor${conversationActor ? ` (${conversationActor})` : ""}`, flat: true }, ...actorOptions(project?.actors, true)]}
              onChange={(id) => updateNode(node.id, { actorId: id || null })}
              className="w-full !text-xs !py-1 !px-2"
            />
          </div>
          <div>
            <label className="text-fw-muted block mb-1">Conversant (listener)</label>
            <EntityPicker
              ariaLabel="Conversant (listener)"
              value={node.conversantId || ""}
              options={[{ value: "", label: "Conversation conversant", flat: true }, ...actorOptions(project?.actors)]}
              onChange={(id) => updateNode(node.id, { conversantId: id || null })}
              className="w-full !text-xs !py-1 !px-2"
            />
          </div>
        </div>
      )}

      {spoken && (
        <>
          <div>
            <label className="text-fw-muted block mb-1">Menu text (shown in the player's choice list)</label>
            <input
              type="text"
              value={node.menuText || ""}
              onChange={(e) => updateNode(node.id, { menuText: e.target.value })}
              placeholder="Short choice text..."
              className={input}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-fw-muted block">Dialogue text</label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => insertTag("[var=Gold]")}
                  className="px-1.5 py-0.5 bg-fw-bg hover:bg-fw-panel border border-fw-border rounded text-[10px] text-amber-400 font-mono"
                  title="Insert variable tag [var=Name]"
                >
                  + [var=]
                </button>
                <button
                  type="button"
                  onClick={() => insertTag('[lua(Variable["Gold"])]')}
                  className="px-1.5 py-0.5 bg-fw-bg hover:bg-fw-panel border border-fw-border rounded text-[10px] text-sky-400 font-mono"
                  title="Insert Lua tag [lua(expression)]"
                >
                  + [lua()]
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              value={node.dialogueText || ""}
              onChange={(e) => updateNode(node.id, { dialogueText: e.target.value })}
              placeholder="Spoken line..."
              className={`${input} py-1.5 resize-none leading-relaxed`}
            />
          </div>
        </>
      )}

      {isGroup && (
        <div>
          <label className="text-fw-muted block mb-1">Title (for you, not shown in game)</label>
          <input
            type="text"
            value={node.menuText || ""}
            onChange={(e) => updateNode(node.id, { menuText: e.target.value })}
            placeholder="e.g. Rich player branch"
            className={input}
          />
        </div>
      )}

      <LuaField
        kind="condition"
        name="Conditions (Lua)"
        label={
          <>
            <Code size={12} className="text-amber-400" />
            Conditions (Lua)
          </>
        }
        hint={<>empty = always</>}
        value={node.conditions || ""}
        onChange={(conditions) => updateNode(node.id, { conditions })}
        placeholder='Variable["Gold"] >= 10'
      />

      <LuaField
        kind="script"
        multiline
        name="Script (Lua)"
        label={
          <>
            <Sparkles size={12} className="text-sky-400" />
            Script (Lua, runs on entry)
          </>
        }
        value={node.script || ""}
        onChange={(script) => updateNode(node.id, { script })}
        placeholder='Variable["Gold"] = Variable["Gold"] - 10'
      />

      {!isGroup && (
        <SequenceField
          name="Sequence"
          label={
            <>
              <Film size={12} className="text-purple-400" />
              Sequence
            </>
          }
          value={node.sequence || ""}
          onChange={(sequence) => updateNode(node.id, { sequence })}
          placeholder="Camera(Closeup, speaker, 2); Delay({{end}})"
        />
      )}

      {!isStart && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-fw-muted block mb-1">When the condition is false</label>
            <select
              value={node.falseConditionAction || "Block"}
              onChange={(e) => updateNode(node.id, { falseConditionAction: e.target.value as FalseConditionAction })}
              className={input}
            >
              <option value="Block">Block</option>
              <option value="Passthrough">Passthrough</option>
            </select>
          </div>
          <div>
            <label className="text-fw-muted block mb-1">Location</label>
            <select
              value={node.locationId || ""}
              onChange={(e) => updateNode(node.id, { locationId: e.target.value || null })}
              className={input}
            >
              <option value="">(None)</option>
              {(project?.locations || []).map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {!isStart && (
        <div>
          <label className="text-fw-muted block mb-1">Description (notes for the team, exported)</label>
          <textarea
            rows={2}
            value={node.description || ""}
            onChange={(e) => updateNode(node.id, { description: e.target.value })}
            className={`${input} resize-y`}
          />
        </div>
      )}

      <div className="pt-3 border-t border-fw-border">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider">Links ({outgoing.length})</span>
          {!linking && (
            <button
              type="button"
              onClick={() => setLinking(true)}
              title="Link to an entry of this or another conversation"
              className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-fw-bg border border-fw-border rounded hover:bg-fw-panel text-fw-accent transition-colors"
            >
              <Link2 size={10} /> Link to…
            </button>
          )}
        </div>
        {linking && <NewLinkForm node={node} conversation={conversation} onDone={() => setLinking(false)} />}
        {outgoing.length === 0 ? (
          !linking && (
            <div className="text-[10px] text-fw-muted italic">
              No links. Drag from the bottom handle to an entry, or to empty space to create one. Hold Ctrl while
              dropping, or use Link to…, to pick an entry or another conversation.
            </div>
          )
        ) : (
          <div className="space-y-1">
            {outgoing.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setSelectedConnectionId(l.id)}
                className="w-full flex items-center gap-1.5 text-left px-1.5 py-1 rounded border border-fw-border bg-fw-bg hover:border-fw-accent"
              >
                <ArrowRight size={11} className="shrink-0 text-fw-muted" />
                <span className="truncate flex-1">{target(l.destConversationId, l.destEntryId)}</span>
                {l.priority !== "Normal" && <span className="text-[9px] text-fw-muted">{l.priority}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {!isStart && (
        <div className="pt-3 border-t border-fw-border">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider flex items-center gap-1.5">
              <FileText size={12} />
              Custom fields
            </span>
            <button
              onClick={() => setFields([...fields, { title: "New Field", type: "Text", value: "" }])}
              className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-fw-bg border border-fw-border rounded hover:bg-fw-panel text-fw-accent transition-colors"
            >
              <Plus size={10} /> Add
            </button>
          </div>
          {fields.length === 0 ? (
            <div className="text-[10px] text-fw-muted py-1.5 italic bg-fw-bg/40 px-2 rounded border border-dashed border-fw-border">
              No custom fields on this entry.
            </div>
          ) : (
            <div className="space-y-1.5">
              {fields.map((f, idx) => {
                const patch = (p: Partial<CustomField>) => setFields(fields.map((x, i) => (i === idx ? { ...x, ...p } : x)));
                return (
                  <div key={idx} className="flex items-center gap-1.5 p-1 bg-fw-bg border border-fw-border rounded">
                    <input
                      type="text"
                      value={f.title}
                      placeholder="Field"
                      onChange={(e) => patch({ title: e.target.value })}
                      className="flex-1 min-w-0 bg-fw-panel border border-fw-border rounded px-1.5 py-0.5 text-[11px] focus:outline-none"
                    />
                    <select
                      value={f.type}
                      onChange={(e) => patch({ type: e.target.value as CustomFieldType })}
                      className="bg-fw-panel border border-fw-border rounded px-1 py-0.5 text-[10px] focus:outline-none"
                    >
                      <option value="Text">Text</option>
                      <option value="Number">Num</option>
                      <option value="Boolean">Bool</option>
                    </select>
                    <input
                      type="text"
                      value={f.value}
                      placeholder="Val"
                      onChange={(e) => patch({ value: e.target.value })}
                      className="flex-1 min-w-0 bg-fw-panel border border-fw-border rounded px-1.5 py-0.5 text-[11px] font-mono focus:outline-none"
                    />
                    <button onClick={() => setFields(fields.filter((_, i) => i !== idx))} className="p-1 text-fw-muted hover:text-red-400">
                      <Trash2 size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A canvas note: team-only text, never exported. */
export function NoteInspector({ note }: { note: Note }) {
  const { updateNote, removeNode } = useConversationStore(
    useShallow((s) => ({ updateNote: s.updateNote, removeNode: s.removeNode }))
  );
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
      <div className="flex items-center justify-between pb-2 border-b border-fw-border">
        <span className="text-sm font-semibold text-fw-text">Note</span>
        <button
          onClick={() => removeNode(note.id)}
          className="p-1.5 text-fw-muted hover:text-fw-error hover:bg-fw-bg rounded transition-colors"
          title="Delete note (Del)"
        >
          <Trash2 size={14} />
        </button>
      </div>
      <input
        value={note.title ?? ""}
        onChange={(e) => updateNote(note.id, { title: e.target.value })}
        placeholder="Title (optional)"
        className={input}
      />
      <textarea
        rows={8}
        value={note.text || ""}
        onChange={(e) => updateNote(note.id, { text: e.target.value })}
        placeholder="Design notes or writer comments..."
        className={`${input} py-1.5 resize-y leading-relaxed`}
      />
      <div className="text-[10px] text-fw-muted">Notes stay in Freewrite and are never exported.</div>
    </div>
  );
}

/** A node group: a titled box on the canvas. Visual only, never exported. */
export function FrameInspector({ frame }: { frame: Frame }) {
  const { updateFrame, removeNode } = useConversationStore(
    useShallow((s) => ({ updateFrame: s.updateFrame, removeNode: s.removeNode }))
  );
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
      <div className="flex items-center justify-between pb-2 border-b border-fw-border">
        <span className="text-sm font-semibold text-fw-text">Node group</span>
        <button
          onClick={() => removeNode(frame.id)}
          className="p-1.5 text-fw-muted hover:text-fw-error hover:bg-fw-bg rounded transition-colors"
          title="Remove the group box (Del). The nodes inside stay."
        >
          <Trash2 size={14} />
        </button>
      </div>
      <div>
        <label className="text-fw-muted block mb-1">Title</label>
        <input
          value={frame.title}
          onChange={(e) => updateFrame(frame.id, { title: e.target.value })}
          className={`${input} py-1`}
        />
      </div>
      <div>
        <label className="text-fw-muted block mb-1">Color</label>
        <div className="flex flex-wrap gap-1.5">
          {FRAME_COLORS.map((c) => {
            const active = (frame.color ?? "slate") === c;
            return (
              <button
                key={c}
                onClick={() => updateFrame(frame.id, { color: c === "slate" ? null : c })}
                title={c}
                aria-pressed={active}
                className={`h-5 w-5 rounded-full border-2 transition-transform hover:scale-110 ${
                  active ? "border-fw-text" : "border-transparent"
                }`}
                style={{ background: frameRgb({ color: c }, 400) }}
              />
            );
          })}
        </div>
      </div>
      <div className="text-[10px] text-fw-muted leading-relaxed">
        Drag the title bar to move the group with the nodes inside it, and the corners to resize it. Ctrl-drag on
        the canvas draws a new group; Ctrl+G groups the selected nodes. Groups only organize the canvas: they never
        change the dialogue and are not exported. For a DS4U group entry (links behind one condition), add a Group
        entry instead.
      </div>
    </div>
  );
}

/**
 * "Link to…" form: picks a conversation (nested on "/") and one of its
 * entries, then adds the link. Another conversation starts on its START,
 * DS4U's way of linking to a whole conversation.
 */
export function NewLinkForm({
  node,
  conversation,
  position,
  bare,
  onDone,
}: {
  node: Entry;
  conversation: Conversation;
  /** Where to put the node of a link into another conversation; left out = beside the source. */
  position?: { x: number; y: number };
  /** No frame of its own, for use inside a popup. */
  bare?: boolean;
  /** Called with the id of the added link, or nothing when cancelled. */
  onDone: (linkId?: string) => void;
}) {
  const { addConnection, setSelectedConnectionId } = useConversationStore(
    useShallow((s) => ({ addConnection: s.addConnection, setSelectedConnectionId: s.setSelectedConnectionId }))
  );
  const project = useProjectStore((s) => s.project);
  const [target, setTarget] = React.useState<LinkTarget | null>(() => {
    const others = (project?.conversations ?? []).filter((c) => c.id !== conversation.id);
    for (const c of [...others, conversation]) {
      const t = defaultTarget(c, conversation, node);
      if (t) return t;
    }
    return null;
  });

  const formRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    formRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  const add = () => {
    if (!target) return;
    const destConv = target.conversationId === conversation.id ? null : target.conversationId;
    const exists = conversation.links.find(
      (l) => l.sourceEntryId === node.id && l.destEntryId === target.entryId && (l.destConversationId ?? null) === destConv
    );
    if (exists) {
      toast("This entry already links there.");
      setSelectedConnectionId(exists.id);
      return;
    }
    onDone(addConnection(node.id, target.entryId, destConv, position) ?? undefined);
  };

  return (
    <div
      ref={formRef}
      className={bare ? "space-y-2" : "fw-pop-in mb-2 space-y-2 rounded border border-fw-accent/50 bg-fw-bg/60 p-2"}
    >
      {target ? (
        <LinkTargetPicker project={project} conversation={conversation} source={node} value={target} onChange={setTarget} />
      ) : (
        <div className="text-[10px] text-fw-muted italic">There is no other entry to link to yet.</div>
      )}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => onDone()}
          className="px-2 py-0.5 rounded border border-fw-border text-fw-muted hover:text-fw-text"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={add}
          disabled={!target}
          className="px-2 py-0.5 rounded bg-fw-accent text-white hover:bg-fw-accent-hover disabled:opacity-40"
        >
          Add link
        </button>
      </div>
    </div>
  );
}
