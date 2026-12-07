import type { Conversation, Entry, Project } from "@freewrite/core";
import { NamePicker } from "../lua/NamePicker";
import { CONVERSATION_SEPARATOR } from "../../features/naming/pathTree";
import { entryLabel } from "./NodeInspector";

const input =
  "w-full bg-fw-bg border border-fw-border rounded px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent";

/** Where a link leads: a conversation and one of its entries. */
export interface LinkTarget {
  conversationId: string;
  entryId: string;
}

/**
 * Entries a link from `source` (in `from`) may lead to inside `to`. Another
 * conversation's START is allowed, which is how DS4U links to a whole
 * conversation; nothing links back into its own START or to itself.
 */
export function linkableEntries(to: Conversation, from: Conversation, source?: Entry): Entry[] {
  const same = to.id === from.id;
  const start = to.entries.filter((e) => e.kind === "start");
  const rest = to.entries.filter((e) => e.kind !== "start" && !(same && e.id === source?.id));
  return same ? rest : [...start, ...rest];
}

/** The target a new pick of conversation `to` starts on: its START, or its first entry. */
export function defaultTarget(to: Conversation, from: Conversation, source?: Entry): LinkTarget | null {
  const first = linkableEntries(to, from, source)[0];
  return first ? { conversationId: to.id, entryId: first.id } : null;
}

/** Label of a link target entry in pickers and lists. */
export function targetEntryLabel(e: Entry | undefined, max = 40): string {
  if (e?.kind === "start") return "START (the whole conversation)";
  return `${e?.externalId != null ? `#${e.externalId} ` : ""}${entryLabel(e, max)}`;
}

/**
 * Conversation picker (nested on "/" like DS4U) plus entry picker, shared by
 * the link inspector and the entry inspector's "Link to…" form.
 */
export function LinkTargetPicker({
  project,
  conversation,
  source,
  value,
  onChange,
}: {
  project: Project | null;
  /** The conversation the link starts in. */
  conversation: Conversation;
  source?: Entry;
  value: LinkTarget;
  onChange: (target: LinkTarget) => void;
}) {
  const destConv = project?.conversations.find((c) => c.id === value.conversationId);
  const entries = destConv ? linkableEntries(destConv, conversation, source) : [];
  const dest = destConv?.entries.find((e) => e.id === value.entryId);
  const missing = !entries.some((e) => e.id === value.entryId);

  return (
    <>
      <div>
        <label className="text-fw-muted block mb-1">Leads to conversation</label>
        <NamePicker
          ariaLabel="Leads to conversation"
          value={value.conversationId}
          nested
          separator={CONVERSATION_SEPARATOR}
          menuWidth={200}
          options={(project?.conversations ?? []).map((c) => ({
            value: c.id,
            label: c.id === conversation.id ? `${c.title} (this one)` : c.title,
            disabled: linkableEntries(c, conversation, source).length === 0,
          }))}
          onChange={(id) => {
            const conv = project?.conversations.find((c) => c.id === id);
            const next = conv && defaultTarget(conv, conversation, source);
            if (next) onChange(next);
          }}
          className="w-full !text-xs !py-1 !px-2"
        />
      </div>

      <div>
        <label className="text-fw-muted block mb-1">Entry</label>
        <select
          aria-label="Leads to entry"
          value={value.entryId}
          onChange={(e) => onChange({ conversationId: value.conversationId, entryId: e.target.value })}
          className={input}
        >
          {missing && <option value={value.entryId}>{dest ? targetEntryLabel(dest, 50) : "(missing)"}</option>}
          {entries.map((e) => (
            <option key={e.id} value={e.id}>
              {targetEntryLabel(e, 50)}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
