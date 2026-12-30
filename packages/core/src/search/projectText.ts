// Every text of a project with the place it lives in, for the project-wide
// search (issue #200). Also meant for the HTML export's asset list (#190).

import type { CustomField } from "../models/customField.js";
import { REFERENCE_SECTION_TYPES } from "../models/document.js";
import { entryActorId, type Project } from "../models/entry.js";
import { isRelationshipField, parseRelationshipValue } from "../models/relationship.js";

export const SEARCH_GROUPS = [
  { id: "dialogue", kinds: ["dialogueText", "menuText", "lua", "sequence", "notes"] },
  { id: "documents", kinds: ["gdd", "screenplay", "map", "moodboard", "graph"] },
  { id: "other", kinds: ["actor", "item", "variable", "field", "scripting", "project"] },
] as const;

export type SearchGroup = (typeof SEARCH_GROUPS)[number]["id"];
export type SearchKind = (typeof SEARCH_GROUPS)[number]["kinds"][number];

/** What to open to show a text. */
export type TextTarget =
  | { type: "conversation"; id: string }
  /** An entry, a note or a group box on a conversation's canvas. */
  | { type: "node"; conversationId: string; id: string }
  | { type: "document"; id: string }
  | { type: "section"; documentId: string; id: string }
  | { type: "location"; id: string }
  | { type: "element"; locationId: string; id: string }
  | { type: "moodboard"; id: string }
  | { type: "boardItem"; moodboardId: string; id: string }
  | { type: "graph"; id: string }
  | { type: "actor"; id: string }
  | { type: "item"; id: string }
  | { type: "variable"; id: string }
  | { type: "luaFunction"; id: string }
  | { type: "sequencerCommand"; id: string }
  | { type: "sequenceShortcut"; id: string }
  | { type: "project" };

export type TextFileType =
  | "conversation"
  | "document"
  | "location"
  | "moodboard"
  | "graph"
  | "actors"
  | "items"
  | "variables"
  | "scripting"
  | "project";

export interface ProjectText {
  /** Stable while the text's owner exists. */
  key: string;
  kind: SearchKind;
  /** The file it belongs to. Actors, items, variables... count as one file each. */
  file: { type: TextFileType; id: string; title: string };
  /** Where in the file, e.g. "#2 · Mitsuki". */
  where: string;
  text: string;
  target: TextTarget;
  /** How many earlier texts of the same owner are identical, in the order the editor shows them. */
  twin: number;
  /** Language code, for a translation: the editor only shows it while that language is picked. */
  language?: string;
}

export function collectProjectTexts(project: Project): ProjectText[] {
  const out: ProjectText[] = [];

  /** Adds the texts of one owner (an entry, a section, an actor...). */
  const owner = (file: ProjectText["file"], id: string, target: TextTarget) => {
    const seen = new Map<string, number>();
    const add = (kind: SearchKind, name: string, where: string, text: string | null | undefined, language?: string) => {
      if (!text) return;
      const twin = seen.get(text) ?? 0;
      seen.set(text, twin + 1);
      out.push({ key: `${file.id}/${id}/${name}`, kind, file, where, text, target, twin, ...(language ? { language } : {}) });
    };
    const fields = (list: CustomField[] | undefined, prefix: string) =>
      (list ?? []).forEach((f, i) => {
        if (isRelationshipField(f)) {
          // Stored as "Actor:3|Sister|75": only the style is something a person wrote.
          add("field", `field${i}`, `${prefix}Relationship`, parseRelationshipValue(f.value)?.style);
          return;
        }
        if (f.type === "Localization") {
          // Its name is only the original's plus the language.
          add("field", `field${i}`, prefix + f.title, f.value, f.title.split(" ").pop());
          return;
        }
        add("field", `field${i}.title`, `${prefix}Field name`, f.title);
        add("field", `field${i}`, prefix + f.title, f.value);
      });
    return { add, fields };
  };

  const actorNames = new Map(project.actors.map((a) => [a.id, a.name]));

  for (const c of project.conversations) {
    const file = { type: "conversation" as const, id: c.id, title: c.title };
    const conv = owner(file, c.id, { type: "conversation", id: c.id });
    conv.add("notes", "title", "Title", c.title);
    conv.add("notes", "description", "Description", c.description);
    conv.fields(c.fields, "");
    for (const e of c.entries) {
      const { add, fields } = owner(file, e.id, { type: "node", conversationId: c.id, id: e.id });
      const nr = e.kind === "start" ? "START" : e.externalId != null ? `#${e.externalId}` : "Entry";
      const speaker = actorNames.get(entryActorId(e, c) ?? "");
      const spoken = speaker ? `${nr} · ${speaker}` : nr;
      add("menuText", "menuText", spoken, e.menuText);
      add("dialogueText", "dialogueText", spoken, e.dialogueText);
      add("lua", "conditions", `${nr} · Conditions`, e.conditions);
      add("lua", "script", `${nr} · Script`, e.script);
      add("sequence", "sequence", spoken, e.sequence);
      add("notes", "description", `${nr} · Description`, e.description);
      fields(e.fields, `${nr} · `);
    }
    for (const n of c.notes) {
      const { add } = owner(file, n.id, { type: "node", conversationId: c.id, id: n.id });
      add("notes", "title", "Note title", n.title);
      add("notes", "text", "Note", n.text);
    }
    for (const f of c.frames) {
      owner(file, f.id, { type: "node", conversationId: c.id, id: f.id }).add("notes", "title", "Group box", f.title);
    }
  }

  for (const d of project.documents) {
    const file = { type: "document" as const, id: d.id, title: d.title };
    const kind = d.category === "screenplay" ? "screenplay" : "gdd";
    const doc = owner(file, d.id, { type: "document", id: d.id });
    doc.add(kind, "title", "Title", d.title);
    doc.add(kind, "description", "Description", d.description);
    doc.add(kind, "tags", "Tags", d.tags.join(", "));
    doc.fields(d.fields, "");
    for (const s of d.sections) {
      const { add } = owner(file, s.id, { type: "section", documentId: d.id, id: s.id });
      add(kind, "title", "Section title", s.title);
      // Sections that show a board, a dialogue or a graph have no text of their own.
      if (!(REFERENCE_SECTION_TYPES as readonly string[]).includes(s.type)) {
        add(kind, "content", s.title || "Untitled section", s.content);
      }
    }
  }

  for (const b of project.moodboards) {
    const file = { type: "moodboard" as const, id: b.id, title: b.title };
    const board = owner(file, b.id, { type: "moodboard", id: b.id });
    board.add("moodboard", "title", "Title", b.title);
    board.add("moodboard", "description", "Description", b.description);
    for (const i of b.items) {
      const { add } = owner(file, i.id, { type: "boardItem", moodboardId: b.id, id: i.id });
      const names = { note: "Note", image: "Picture", video: "Video", website: "Website" };
      add("moodboard", "text", names[i.type], i.text);
      if (!i.url.startsWith("data:")) add("moodboard", "url", `${names[i.type]} link`, i.url);
    }
    for (const l of b.links) {
      owner(file, l.id, { type: "boardItem", moodboardId: b.id, id: l.sourceId }).add("moodboard", "label", "Link label", l.label);
    }
    for (const f of b.frames) {
      owner(file, f.id, { type: "boardItem", moodboardId: b.id, id: f.id }).add("moodboard", "title", "Group box", f.title);
    }
  }

  for (const g of project.relationshipGraphs) {
    const { add } = owner({ type: "graph", id: g.id, title: g.title }, g.id, { type: "graph", id: g.id });
    add("graph", "title", "Title", g.title);
    add("graph", "description", "Description", g.description);
  }

  for (const l of project.locations) {
    const file = { type: "location" as const, id: l.id, title: l.name };
    const loc = owner(file, l.id, { type: "location", id: l.id });
    loc.add("map", "name", "Name", l.name);
    loc.add("map", "description", "Description", l.description);
    loc.fields(l.fields, "");
    for (const e of l.elements) {
      const { add, fields } = owner(file, e.id, { type: "element", locationId: l.id, id: e.id });
      add("map", "name", "Element", e.name);
      add("map", "description", e.name || "Element", e.description);
      fields(e.fields, `${e.name} · `);
    }
  }

  const actors = { type: "actors" as const, id: "actors", title: "Actors" };
  for (const a of project.actors) {
    const { add, fields } = owner(actors, a.id, { type: "actor", id: a.id });
    add("actor", "name", "Name", a.name);
    add("actor", "description", a.name, a.description);
    fields(a.fields, `${a.name} · `);
  }

  const items = { type: "items" as const, id: "items", title: "Quests & items" };
  for (const i of project.items) {
    const { add, fields } = owner(items, i.id, { type: "item", id: i.id });
    add("item", "name", i.isItem ? "Item name" : "Quest name", i.name);
    add("item", "description", i.name, i.description);
    add("item", "successDescription", `${i.name} · Success`, i.successDescription);
    add("item", "failureDescription", `${i.name} · Failure`, i.failureDescription);
    fields(i.fields, `${i.name} · `);
  }

  const variables = { type: "variables" as const, id: "variables", title: "Variables" };
  for (const v of project.variables) {
    const { add } = owner(variables, v.id, { type: "variable", id: v.id });
    add("variable", "name", "Name", v.name);
    if (typeof v.initialValue === "string") add("variable", "initialValue", `${v.name} · Value`, v.initialValue);
    add("variable", "description", v.name, v.description);
  }

  const scripting = { type: "scripting" as const, id: "scripting", title: "Scripting" };
  for (const f of project.lua.customFunctions) {
    const { add } = owner(scripting, f.id, { type: "luaFunction", id: f.id });
    add("scripting", "name", "Lua function", f.name);
    add("scripting", "description", f.name, f.description);
    f.params.forEach((p, i) => add("scripting", `param${i}`, `${f.name} · Parameter`, p.name));
    add("scripting", "simulator", `${f.name} · Simulator`, f.simulator);
  }
  for (const c of project.sequencer.customCommands) {
    const { add } = owner(scripting, c.id, { type: "sequencerCommand", id: c.id });
    add("scripting", "name", "Sequencer command", c.name);
    add("scripting", "description", c.name, c.description);
    c.params.forEach((p, i) => add("scripting", `param${i}`, `${c.name} · Parameter`, p.name));
  }
  for (const s of project.sequencer.shortcuts) {
    const { add } = owner(scripting, s.id, { type: "sequenceShortcut", id: s.id });
    add("scripting", "name", "Shortcut", s.name);
    add("scripting", "value", s.name, s.value);
    add("scripting", "description", `${s.name} · Description`, s.description);
  }

  const { add } = owner({ type: "project", id: "project", title: "Project" }, "project", { type: "project" });
  add("project", "name", "Name", project.project.name);
  add("project", "author", "Author", project.project.author);
  add("project", "description", "Description", project.project.description);

  return out;
}
