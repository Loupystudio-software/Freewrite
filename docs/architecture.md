# Freewrite Architecture

## Overview

Freewrite is a monorepo organized into apps and packages.

## Packages

### `@freewrite/core`
Pure TypeScript data model, Zod validation schemas, and serialization utilities. No React, no browser APIs.

- **Models**: `Project`, `Actor`, `Conversation`, `Entry`, `Link`, `Note`, `Frame`, `Variable`, `Item`, `Location`, `NarrativeDocument`
- **Simulation**: `EntrySimulationEngine` (DS4U link rules) on top of `DS4ULuaRuntime` (fengari)
- **Dialogue System for Unity**: `exportEntryProjectToDialogueSystemCSV`, `exportEntryProjectToChatMapperXML` and the matching `importEntryProject…` functions
- **DS4U database (.asset)**: `importEntryProjectFromDS4UAsset` / `exportEntryProjectToDS4UAsset` read and write the DialogueDatabase ScriptableObject (Unity text serialization, `unityYaml.ts`). Data Freewrite does not model is kept in each record's `metadata.ds4u` and in `metadata.exportSettings.ds4uAsset`, so an untouched database is written back byte for byte
- **Collaboration**: Yjs bindings (`initYDocFromProject`, per-entry/link/note/frame sync, `upgradeYDocToEntryModel`)
- **Validation**: `validateProject()` — returns structured errors and warnings
- **Serialization**: `serialize()`, `deserialize()`, `createEmptyProject()`

### `@freewrite/ui`
Shared UI primitives — populated in Milestone 2+.

## Apps

### `apps/web`
React 18 + Vite + Tailwind CSS v3 browser application.

- **State**: Zustand (`projectStore`)
- **Storage**: File System Access API (with `<input type="file">` fallback) + IndexedDB cache
- **Layout**: AppShell → TopBar + Sidebar + CanvasArea + Inspector + BottomBar

### `apps/server`
Node.js skeleton for Milestone 4 (Yjs + Hocuspocus real-time collaboration).

## Project File Format

```json
{
  "format": "freewrite",
  "schemaVersion": "2.0.0",
  "project": { "id": "uuid", "name": "...", ... },
  "actors": [...],
  "conversations": [...],
  "variables": [...],
  "items": [],
  "locations": [],
  "documents": [],
  "lua": { "customFunctions": [], "enabledPacks": [] },
  "metadata": { "applicationVersion": "0.1.0", "exportSettings": {} }
}
```

## Dialogue model (schema 2.0.0)

Conversations follow Pixel Crushers' Dialogue System for Unity (DS4U): everything in a conversation is a dialogue entry.

- **Entry**: `kind` is `start` (DS4U entry 0, one per conversation), `entry` or `group` (DS4U IsGroup). Each entry has an actor and conversant (empty means the conversation's), menu text, dialogue text, sequence, Lua `conditions` and `script`, `falseConditionAction` (Block or Passthrough), description, location and custom fields. An entry is a player line when its actor is marked as the player; there is no separate response node.
- **Link**: from an entry to an entry, with a DS4U priority (`Low` to `High`). `destConversationId` points into another conversation (DS4U IsConnector); `null` means the same one. Links have no conditions: put the check on the destination entry or on a group.
- **Note**: canvas text for the team. Never exported.
- **Frame** (node group): a titled box on the canvas, drawn with Ctrl-drag or Ctrl+G around the selection. Dragging it by its title bar moves the nodes inside it (a node belongs when its center is inside, a smaller group when it fits entirely). Purely visual, never exported; not to be confused with a group entry (DS4U IsGroup). Rooms created before frames existed get the `frames` Y.Map on first use.

Files and shared rooms saved as schema 1.0.0 (typed nodes: dialogue, player response, condition, action, end, comment) are migrated when they load (`migration/toEntryModel.ts`). Ids the migration creates are derived from existing ids, so every client upgrading the same room writes the same data.

## Milestones

| Milestone | Scope |
|-----------|-------|
| 1 (current) | Monorepo scaffold, core data model, app shell, file I/O |
| 2 | React Flow canvas, node CRUD, conversation editing |
| 3 | Actor/variable management, import/export (Articy, CSV) |
| 4 | Real-time collaboration (Yjs + Hocuspocus) |
