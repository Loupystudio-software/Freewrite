// How one record (an entry, an actor, a document...) is kept in a shared Y.Doc.
//
// A record used to be one plain value, so whoever wrote last replaced all of
// it: two people typing in different sections of a document, or in different
// fields of an entry, erased each other's letters. A record is now a Y.Map
// with one key per property. Texts people type are Y.Text, so letters typed at
// the same moment are all kept, and lists of parts (document sections, custom
// fields) are Y.Arrays of such maps. Everything else stays a plain value.
//
// Rooms saved by earlier versions hold plain records: reading accepts both,
// and writing to a plain record turns it into a map.

import * as Y from "yjs";

type Plain = Record<string, unknown>;

const TEXT_KEYS = new Set([
  "name",
  "title",
  "text",
  "content",
  "description",
  "successDescription",
  "failureDescription",
  "menuText",
  "dialogueText",
  "sequence",
  "conditions",
  "script",
]);
const LIST_KEYS = new Set(["fields", "sections"]);

const TEXT_FIELD_TYPES = new Set<unknown>(["Text", "Localization"]);

/** Whether a property is text people type. A custom field's value only is for some types. */
const isText = (key: string, value: unknown, owner: Plain): value is string =>
  typeof value === "string" && (TEXT_KEYS.has(key) || (key === "value" && TEXT_FIELD_TYPES.has(owner.type)));

const isList = (key: string, value: unknown): value is Plain[] => LIST_KEYS.has(key) && Array.isArray(value);

const sameJson = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

// --- Reading -------------------------------------------------------------------

/** What each map read as, so an unchanged record stays the same object and isn't drawn again. */
const known = new WeakMap<Y.Map<unknown>, Plain>();
const watched = new WeakSet<Y.Doc>();

/** Forgets what was read from maps that change. */
function watch(doc: Y.Doc | null): void {
  if (!doc || watched.has(doc)) return;
  watched.add(doc);
  doc.on("afterTransaction", (transaction: Y.Transaction) => {
    transaction.changedParentTypes.forEach((_events, type) => {
      known.delete(type as unknown as Y.Map<unknown>);
    });
  });
}

function readList(list: Y.Array<unknown>): unknown[] {
  const out: unknown[] = [];
  const ids = new Set<unknown>();
  list.forEach((raw) => {
    const item = readShared(raw);
    // Two people who move the same section at once each leave a copy: show one.
    const id = (item as Plain | null)?.id;
    if (typeof id === "string") {
      if (ids.has(id)) return;
      ids.add(id);
    }
    out.push(item);
  });
  return out;
}

/** The plain value behind anything kept in the shared document. */
export function readShared<T = unknown>(raw: unknown): T {
  if (raw instanceof Y.Text) return raw.toString() as T;
  if (raw instanceof Y.Array) return readList(raw) as T;
  if (!(raw instanceof Y.Map)) return raw as T;
  watch(raw.doc);
  let value = known.get(raw);
  if (!value) {
    value = {};
    for (const [key, v] of raw.entries()) value[key] = readShared(v);
    known.set(raw, value);
  }
  return value as T;
}

// --- Writing -------------------------------------------------------------------

function toShared(key: string, value: unknown, owner: Plain): unknown {
  if (isText(key, value, owner)) return new Y.Text(value);
  if (isList(key, value)) {
    const list = new Y.Array<unknown>();
    list.push(value.map(recordToYMap));
    return list;
  }
  return value;
}

export function recordToYMap(record: object): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) map.set(key, toShared(key, value, record as Plain));
  }
  return map;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** The part that differs between two texts, never cutting an emoji in half. */
export function textChange(before: string, after: string): { at: number; removed: number; inserted: string } {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start--;
  let end = 0;
  while (end < most - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end++;
  if (end > 0 && isLowSurrogate(before.charCodeAt(before.length - end))) end--;
  return { at: start, removed: before.length - start - end, inserted: after.slice(start, after.length - end) };
}

function updateText(text: Y.Text, next: string): void {
  const before = text.toString();
  if (before === next) return;
  const { at, removed, inserted } = textChange(before, next);
  if (removed) text.delete(at, removed);
  if (inserted) text.insert(at, inserted);
}

/** What tells one part of a list from another: its id, or a custom field's title. */
const partKey = (part: unknown): unknown => (part as Plain | null)?.id ?? (part as Plain | null)?.title;

/** Pairs of positions [in a, in b] holding the same part, in order (longest common subsequence). */
function matchParts(a: unknown[], b: unknown[]): [number, number][] {
  const pairs: [number, number][] = [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) pairs.push([start, start++]);
  let endA = a.length;
  let endB = b.length;
  const tail: [number, number][] = [];
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) tail.unshift([--endA, --endB]);
  const rows = endA - start;
  const cols = endB - start;
  if (rows && cols) {
    const best = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        best[i][j] = a[start + i] === b[start + j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
      }
    }
    for (let i = 0, j = 0; i < rows && j < cols; ) {
      if (a[start + i] === b[start + j]) pairs.push([start + i++, start + j++]);
      else if (best[i + 1][j] >= best[i][j + 1]) i++;
      else j++;
    }
  }
  return [...pairs, ...tail];
}

function updateList(list: Y.Array<unknown>, next: Plain[]): void {
  const parts = list.toArray();
  const before = parts.map((p) => partKey(readShared(p)));
  const after = next.map(partKey);
  let pairs = matchParts(before, after);
  // Same number of parts without ids: a custom field was renamed, not replaced.
  if (before.length === after.length && pairs.length < after.length && next.every((p) => p.id === undefined)) {
    pairs = after.map((_, i) => [i, i]);
  }
  const kept = new Map(pairs.map(([i, j]) => [j, i]));
  const keptBefore = new Set(pairs.map(([i]) => i));
  for (let i = parts.length - 1; i >= 0; i--) if (!keptBefore.has(i)) list.delete(i, 1);
  next.forEach((part, j) => {
    const i = kept.get(j);
    if (i === undefined) {
      list.insert(j, [recordToYMap(part)]);
      return;
    }
    const old = parts[i];
    if (old instanceof Y.Map) updateRecordMap(old, part);
    else if (!sameJson(old, part)) {
      list.delete(j, 1);
      list.insert(j, [recordToYMap(part)]);
    }
  });
}

/** Sets one property of a new record. */
export function setShared(map: Y.Map<unknown>, key: string, value: unknown): void {
  map.set(key, toShared(key, value, {}));
}

/** Writes one property, touching only what differs from what the map holds. */
export function writeShared(map: Y.Map<unknown>, key: string, value: unknown, owner: object = {}): void {
  const current = map.get(key);
  if (current instanceof Y.Text && isText(key, value, owner as Plain)) updateText(current, value);
  else if (current instanceof Y.Array && isList(key, value)) updateList(current, value);
  else if (!map.has(key) || !sameJson(readShared(current), value)) map.set(key, toShared(key, value, owner as Plain));
}

function updateRecordMap(map: Y.Map<unknown>, next: object): void {
  if (sameJson(readShared(map), next)) return;
  known.delete(map);
  for (const key of Array.from(map.keys())) if ((next as Plain)[key] === undefined) map.delete(key);
  for (const [key, value] of Object.entries(next)) if (value !== undefined) writeShared(map, key, value, next);
  known.delete(map);
}

/** Adds a record under its id, or writes what changed in it. Call inside a transaction. */
export function writeRecord(map: Y.Map<unknown>, record: { id: string }): void {
  writeRecordAt(map, record.id, record);
}

export function writeRecordAt(map: Y.Map<unknown>, key: string, record: object): void {
  const current = map.get(key);
  if (current instanceof Y.Map) updateRecordMap(current, record);
  else map.set(key, recordToYMap(record));
}

/** Turns the plain records of a room saved by an earlier version into maps. */
export function upgradeRecords(map: Y.Map<unknown>, skip?: (id: string) => boolean): void {
  for (const [id, record] of Array.from(map.entries())) {
    if (record instanceof Y.Map || !record || typeof record !== "object" || skip?.(id)) continue;
    map.set(id, recordToYMap(record));
  }
}
