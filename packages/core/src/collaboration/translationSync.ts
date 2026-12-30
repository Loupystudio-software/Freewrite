// Translations are sent apart from the entry, actor or quest they belong to.
// Those sync as one value each, so two people translating the same line into
// different languages (or one rewriting it while another translates) would
// otherwise undo each other. The "translations" map holds what was written
// during the session; the records keep the translations they arrived with.

import * as Y from "yjs";
import type { CustomField } from "../models/customField.js";
import { readShared, writeRecord, writeRecordAt } from "./recordSync.js";

interface Record_ {
  id: string;
  fields?: CustomField[];
}

/** What a session wrote for one translation field; null when it was removed. */
type Stored = { value: string; source?: string } | null;
type Overrides = Map<string, Stored>;

const MAP = "translations";

/** Kept like a custom field, so two people can type in the same translation. Earlier versions kept a plain value. */
function readStored(raw: unknown): Stored {
  const { value, source } = readShared<{ value: string; source?: string } | null>(raw) ?? {};
  return value === undefined ? null : { value, ...(source !== undefined ? { source } : {}) };
}
function writeStored(map: Y.Map<unknown>, key: string, next: Stored): void {
  if (next) writeRecordAt(map, key, { type: "Localization", ...next });
  else map.set(key, null);
}
const keyOf = (recordId: string, title: string) => `${recordId}/${title}`;
const isTranslation = (f: CustomField) => f.type === "Localization";
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A record without its translations, to tell whether anything else changed. */
function withoutTranslations<T extends Record_>(record: T): T {
  return record.fields?.some(isTranslation) ? { ...record, fields: record.fields.filter((f) => !isTranslation(f)) } : record;
}

/**
 * A changed record with the translations its shared copy already had. What the
 * session wrote stays in the "translations" map only: added to the record too,
 * by two people at once, a translation would show up twice.
 */
function withStoredTranslations<T extends Record_>(record: T, old: T): T {
  if (!record.fields?.some(isTranslation)) return record;
  const stored = new Map((old.fields ?? []).filter(isTranslation).map((f) => [f.title, f]));
  return { ...record, fields: record.fields.flatMap((f) => (isTranslation(f) ? stored.get(f.title) ?? [] : f)) };
}

function apply<T extends Record_>(record: T, overrides: Overrides): T {
  const left = new Map(overrides);
  const fields: CustomField[] = [];
  for (const f of record.fields ?? []) {
    const o = left.get(f.title);
    // A field of the same name that is no translation wins.
    if (o === undefined || !isTranslation(f)) fields.push(f);
    else if (o) fields.push({ title: f.title, type: "Localization", ...o });
    left.delete(f.title);
  }
  // Sorted: the map's order differs from one person to the next.
  for (const [title, o] of [...left].sort(([a], [b]) => (a < b ? -1 : 1))) if (o) fields.push({ title, type: "Localization", ...o });
  return { ...record, fields };
}

const applied = new WeakMap<object, { overrides: string; result: unknown }>();

/** Puts the session's translations into records read from the shared document. */
export function translationReader(doc: Y.Doc): <T extends Record_>(record: T) => T {
  const byRecord = new Map<string, Overrides>();
  doc.getMap(MAP).forEach((stored, key) => {
    const at = key.indexOf("/");
    const id = key.slice(0, at);
    let overrides = byRecord.get(id);
    if (!overrides) byRecord.set(id, (overrides = new Map()));
    overrides.set(key.slice(at + 1), readStored(stored));
  });
  return (record) => {
    const overrides = byRecord.get(record.id);
    if (!overrides) return record;
    // The same result object while nothing changed, so the editor doesn't redraw it.
    const signature = JSON.stringify([...overrides]);
    const known = applied.get(record);
    if (known?.overrides === signature) return known.result as typeof record;
    const result = apply(record, overrides);
    applied.set(record, { overrides: signature, result });
    return result;
  };
}

/** Writes one record, its translations apart. Call inside a transaction. */
export function writeTranslatedRecord<T extends Record_>(doc: Y.Doc, map: Y.Map<unknown>, record: T): void {
  const old = readShared<T | undefined>(map.get(record.id));
  if (old === record) return;
  const stored = doc.getMap(MAP);
  const texts = new Map<string, Stored>();
  for (const f of record.fields ?? []) {
    if (isTranslation(f) && !texts.has(f.title)) texts.set(f.title, { value: f.value, ...(f.source !== undefined ? { source: f.source } : {}) });
  }
  const before = new Map<string, Stored>();
  for (const f of old?.fields ?? []) {
    if (isTranslation(f) && !before.has(f.title)) before.set(f.title, { value: f.value, ...(f.source !== undefined ? { source: f.source } : {}) });
  }

  // A new record carries its translations itself.
  if (!old) writeRecord(map, record);
  else if (!sameJson(withoutTranslations(old), withoutTranslations(record))) writeRecord(map, withStoredTranslations(record, old));

  for (const title of new Set([...texts.keys(), ...before.keys()])) {
    const key = keyOf(record.id, title);
    const current = stored.has(key) ? readStored(stored.get(key)) : old ? before.get(title) ?? null : undefined;
    const next = texts.get(title) ?? null;
    if (current !== undefined && !sameJson(current, next)) writeStored(stored, key, next);
  }
  // Written in the session, gone from the record now.
  const prefix = `${record.id}/`;
  stored.forEach((value, key) => {
    if (value && key.startsWith(prefix) && !texts.has(key.slice(prefix.length))) stored.set(key, null);
  });
}

export function clearTranslations(doc: Y.Doc): void {
  doc.getMap(MAP).clear();
}
