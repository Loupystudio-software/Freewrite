import { useMemo } from "react";
import {
  BUILTIN_SEQUENCER_COMMANDS,
  SEQUENCER_PACKS,
  projectSequencerCommands,
  type SequenceRow,
  type SequencerCommandInfo,
  type SequencerParam,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import type { NameOption } from "../lua/NamePicker";

export const SEQUENCER_DOCS = "https://www.pixelcrushers.com/dialogue_system/manual2x/html/sequencer_command_reference.html";
export const SEQUENCES_DOCS = "https://www.pixelcrushers.com/dialogue_system/manual2x/html/cutscene_sequences.html";

export interface SequenceCatalog {
  /** Built-ins, then enabled packs, then the project's own commands. */
  commands: SequencerCommandInfo[];
  /** Commands of the enabled packs, by pack name. */
  packs: { name: string; commands: SequencerCommandInfo[] }[];
  custom: SequencerCommandInfo[];
  shortcuts: { name: string; value: string; description: string }[];
  actors: string[];
  variables: string[];
  entries: NameOption[];
}

/** Project data the sequence editor offers. */
export function useSequenceCatalog(): SequenceCatalog {
  const project = useProjectStore((s) => s.project);
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const conversation = project?.conversations.find((c) => c.id === activeConversationId);
  return useMemo(() => {
    const settings = project?.sequencer;
    const packs = SEQUENCER_PACKS.filter((p) => settings?.enabledPacks?.includes(p.id)).map((p) => ({ name: p.name, commands: p.commands }));
    const extra = projectSequencerCommands(settings);
    const custom = extra.slice(packs.reduce((n, p) => n + p.commands.length, 0));
    return {
      commands: [...BUILTIN_SEQUENCER_COMMANDS, ...extra],
      packs,
      custom,
      shortcuts: (settings?.shortcuts ?? []).filter((s) => s.name.trim()),
      actors: (project?.actors ?? []).map((a) => a.name).filter(Boolean),
      variables: (project?.variables ?? []).map((v) => v.name).filter(Boolean),
      entries: (conversation?.entries ?? [])
        .filter((n) => n.kind !== "start" && typeof n.externalId === "number")
        .map((n) => {
          const text = n.dialogueText || n.menuText || n.description || "(empty)";
          return { value: String(n.externalId), label: `#${n.externalId} ${text.length > 40 ? text.slice(0, 40) + "…" : text}` };
        }),
    };
  }, [project?.sequencer, project?.actors, project?.variables, conversation?.entries]);
}

/** Values the editor suggests for a parameter. */
export function suggestionsFor(param: SequencerParam, cat: SequenceCatalog, messages: string[]): NameOption[] {
  const plain = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));
  const extra = param.options ?? [];
  switch (param.type) {
    case "subject":
      return plain([...new Set(["speaker", "listener", ...extra, ...cat.actors])]);
    case "object":
      return plain([...new Set([...extra, ...cat.actors])]);
    case "audio":
      return plain(["entrytag", "entrytaglocal", ...extra]);
    case "angle":
      return plain(["default", "original", "Closeup", "Medium", "Full", "Wide", ...extra]);
    case "actor":
      return plain(cat.actors);
    case "variable":
      return plain(cat.variables);
    case "entry":
      return cat.entries;
    case "message":
      return plain([...new Set(["Typed", ...messages, ...extra])]);
    case "duration":
      return plain(["{{end}}", ...extra]);
    case "boolean":
      return plain(["true", "false"]);
    default:
      return plain(extra);
  }
}

/** One item of the DS4U-style insert menu: a label path and what it adds. */
export interface SequenceMenuItem extends NameOption {
  /** Rows to add; a command row with blanks opens the point-and-click editor. */
  rows?: SequenceRow[];
  /** Opens this URL instead. */
  href?: string;
}

const cmd = (name: string, args: string[] = []): SequenceRow => ({
  kind: "command",
  name,
  args,
  required: false,
  at: { kind: "start" },
  send: "",
});

/** A blank row for a command, its required parameters left to fill in. */
export function blankCommandRow(info: SequencerCommandInfo): SequenceRow {
  const args: string[] = [];
  info.params.forEach((p) => {
    if (!p.optional && !p.repeat) args.push(p.type === "choice" && p.options?.length ? p.options[0] : "");
  });
  return cmd(info.name, args);
}

/**
 * The insert menu of DS4U's sequence field: Help, the shortcuts, Continue,
 * drag-n-drop helpers, every command and the project's {{shortcuts}}.
 */
export function sequenceMenu(cat: SequenceCatalog): SequenceMenuItem[] {
  const items: SequenceMenuItem[] = [];
  const add = (label: string, rows?: SequenceRow[], href?: string) => items.push({ value: `m${items.length}`, label, rows, href });
  add("Help/Cutscene sequences (DS4U manual)", undefined, SEQUENCES_DOCS);
  add("Help/Sequencer command reference", undefined, SEQUENCER_DOCS);
  items.push({ value: "hdr", label: "Shortcuts:", disabled: true });
  add("Include Dialogue Manager's Default Sequence", [{ kind: "shortcut", name: "default" }]);
  add("Delay for subtitle length", [cmd("Delay", ["{{end}}"])]);
  add("Cut to speaker's default camera angle", [cmd("Camera", ["default"])]);
  add("Update quest tracker", [cmd("UpdateTracker")]);
  add("Randomize next entry/Allow repeats", [cmd("RandomizeNextEntry")]);
  add("Randomize next entry/Avoid repeats", [cmd("RandomizeNextEntry", ["norepeat"])]);
  add("None (null command with zero duration)", [cmd("None")]);
  add("Continue/Simulate continue button click", [cmd("Continue")]);
  add("Continue/Enable continue button", [cmd("SetContinueMode", ["true"])]);
  add("Continue/Disable continue button", [cmd("SetContinueMode", ["false"])]);
  add("Audio/Voiceover for this entry (entrytag)", [cmd("AudioWait", ["entrytag"])]);
  add("Audio/Play a clip", [cmd("Audio", [""])]);
  add("Audio/Play a clip and wait", [cmd("AudioWait", [""])]);
  add("Audio/Stop the speaker's audio", [cmd("AudioStop")]);
  add("GameObject/Activate", [cmd("SetActive", ["", "true"])]);
  add("GameObject/Deactivate", [cmd("SetActive", ["", "false"])]);
  add("GameObject/Move the speaker to", [cmd("MoveTo", [""])]);
  add("GameObject/Speaker looks at listener", [cmd("LookAt", ["listener"])]);
  add("GameObject/Send a message to", [cmd("SendMessage", [""])]);
  add("Component/Enable", [cmd("SetEnabled", ["", "true"])]);
  add("Component/Disable", [cmd("SetEnabled", ["", "false"])]);
  const builtIn = [...BUILTIN_SEQUENCER_COMMANDS].sort((a, b) => a.name.localeCompare(b.name));
  for (const c of builtIn) add(`All Sequencer Commands/${c.name}`, [blankCommandRow(c)]);
  for (const pack of cat.packs) for (const c of pack.commands) add(`${pack.name}/${c.name}`, [blankCommandRow(c)]);
  for (const c of cat.custom) add(`Custom commands/${c.name}`, [blankCommandRow(c)]);
  if (cat.shortcuts.length === 0) items.push({ value: "noshort", label: "Shortcuts/None yet (add them under Scripting)", disabled: true });
  for (const s of cat.shortcuts) add(`Shortcuts/{{${s.name}}}`, [{ kind: "shortcut", name: s.name }]);
  return items;
}

/** Whether a row still has required parameters to fill in. */
export function needsParams(row: SequenceRow, commands: SequencerCommandInfo[]): boolean {
  if (row.kind !== "command") return false;
  const info = commands.find((c) => c.name === row.name);
  return !!info?.params.some((p, i) => !p.optional && !p.repeat && !(row.args[i] ?? "").trim());
}
