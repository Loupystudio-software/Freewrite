import { LINK_PRIORITIES, type Conversation, type Link, type LinkPriority } from "@freewrite/core";
import { ArrowRight, Info, Trash2 } from "lucide-react";
import { useConversationStore } from "../../stores/conversationStore";
import { useProjectStore } from "../../stores/projectStore";
import { entryLabel } from "./NodeInspector";
import { NamePicker } from "../lua/NamePicker";
import { CONVERSATION_SEPARATOR } from "../../features/naming/pathTree";

const PRIORITY_NAMES: Record<LinkPriority, string> = {
  Low: "Low",
  BelowNormal: "Below normal",
  Normal: "Normal",
  AboveNormal: "Above normal",
  High: "High",
};

const input =
  "w-full bg-fw-bg border border-fw-border rounded px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent";

/** A DS4U link: priority, and where it leads (this or another conversation). */
export function ConnectionInspector({ connection, conversation }: { connection: Link; conversation: Conversation }) {
  const { updateConnection, removeConnection, setSelectedConnectionId, focusNode } = useConversationStore();
  const project = useProjectStore((s) => s.project);
  const destConvId = connection.destConversationId ?? conversation.id;
  const destConv = project?.conversations.find((c) => c.id === destConvId);
  const source = conversation.entries.find((e) => e.id === connection.sourceEntryId);
  const dest = destConv?.entries.find((e) => e.id === connection.destEntryId);
  const external = destConvId !== conversation.id;
  const pickable = (destConv?.entries ?? []).filter((e) => e.kind !== "start" && !(destConvId === conversation.id && e.id === source?.id));

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
      <div className="flex items-center gap-1.5 text-fw-text">
        <span className="truncate flex-1" title={entryLabel(source, 200)}>
          {entryLabel(source)}
        </span>
        <ArrowRight size={12} className="text-fw-muted shrink-0" />
        <span className="truncate flex-1 text-right" title={entryLabel(dest, 200)}>
          {external && destConv ? `${destConv.title}: ` : ""}
          {entryLabel(dest)}
        </span>
      </div>

      <div>
        <label className="text-fw-muted block mb-1">Priority</label>
        <select
          value={connection.priority}
          onChange={(e) => updateConnection(connection.id, { priority: e.target.value as LinkPriority })}
          className={input}
        >
          {[...LINK_PRIORITIES].reverse().map((p) => (
            <option key={p} value={p}>
              {PRIORITY_NAMES[p]}
            </option>
          ))}
        </select>
        <div className="text-[10px] text-fw-muted mt-1 leading-relaxed">
          Links on the highest level with a true condition win; lower levels are only tried when none of them can be
          followed.
        </div>
      </div>

      <div>
        <label className="text-fw-muted block mb-1">Leads to conversation</label>
        <NamePicker
          ariaLabel="Leads to conversation"
          value={destConvId}
          nested
          separator={CONVERSATION_SEPARATOR}
          options={(project?.conversations ?? []).map((c) => ({
            value: c.id,
            label: c.id === conversation.id ? `${c.title} (this one)` : c.title,
            disabled: !c.entries.some((x) => x.kind !== "start"),
          }))}
          onChange={(id) => {
            const conv = project?.conversations.find((c) => c.id === id);
            const first = conv?.entries.find((x) => x.kind !== "start");
            if (!conv || !first) return;
            updateConnection(connection.id, { destConversationId: conv.id, destEntryId: first.id });
          }}
          className="w-full !text-xs !py-1 !px-2"
        />
      </div>

      <div>
        <label className="text-fw-muted block mb-1">Entry</label>
        <select
          value={connection.destEntryId}
          onChange={(e) => updateConnection(connection.id, { destEntryId: e.target.value })}
          className={input}
        >
          {!dest && <option value={connection.destEntryId}>(missing)</option>}
          {pickable.map((e) => (
            <option key={e.id} value={e.id}>
              {e.externalId != null ? `#${e.externalId} ` : ""}
              {entryLabel(e, 50)}
            </option>
          ))}
        </select>
      </div>

      {external && (
        <div className="flex gap-1.5 text-[10px] text-fw-muted bg-fw-bg/60 border border-dashed border-fw-border rounded p-2 leading-relaxed">
          <Info size={12} className="shrink-0 mt-px" />
          <span>
            This link jumps to another conversation. The simulator follows it and exports write it as a DS4U cross-conversation
            link.{" "}
            {destConv && dest && (
              <button type="button" className="text-fw-accent hover:underline" onClick={() => focusNode(destConv.id, dest.id)}>
                Open it
              </button>
            )}
          </span>
        </div>
      )}

      <div className="pt-2 border-t border-fw-border flex justify-end">
        <button
          onClick={() => {
            removeConnection(connection.id);
            setSelectedConnectionId(null);
          }}
          className="flex items-center gap-1 px-2 py-1 rounded border border-fw-border text-fw-muted hover:text-fw-error hover:border-fw-error/60"
        >
          <Trash2 size={11} /> Delete link
        </button>
      </div>
    </div>
  );
}
