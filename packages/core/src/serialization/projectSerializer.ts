import { v4 as uuidv4 } from "uuid";
import type { Project } from "../models/entry.js";
import { deserializeEntryProject } from "../migration/toEntryModel.js";

export const APP_VERSION = "0.1.0";
export const SCHEMA_VERSION = "2.0.0";
/** 1.0.0 files are migrated to 2.0.0 on load. */
export const SUPPORTED_SCHEMA_VERSIONS = ["1.0.0", "2.0.0"];

export function createEmptyProject(name: string, author: string = ""): Project {
  const now = new Date().toISOString();
  return {
    format: "freewrite",
    schemaVersion: "2.0.0",
    project: {
      id: uuidv4(),
      name: name.trim() || "Untitled Project",
      description: "",
      author: author.trim(),
      createdAt: now,
      updatedAt: now,
    },
    actors: [
      {
        id: uuidv4(),
        externalId: 1,
        name: "Player",
        description: "The player character.",
        isPlayer: true,
        pictures: [],
        portrait: null,
        color: "#34d399",
        fields: [],
        metadata: {},
      },
      {
        id: uuidv4(),
        externalId: 2,
        name: "NPC",
        description: "Default non-player character.",
        isPlayer: false,
        pictures: [],
        portrait: null,
        color: "#3b82f6",
        fields: [],
        metadata: {},
      },
    ],
    conversations: [],
    variables: [],
    items: [],
    locations: [],
    documents: [],
    moodboards: [],
    relationshipGraphs: [],
    pictureFiles: {},
    relationshipStyles: [],
    lua: { customFunctions: [], enabledPacks: [] },
    sequencer: { enabledPacks: [], customCommands: [], shortcuts: [] },
    fieldPresets: [],
    localization: { mainLanguage: "", languages: [] },
    metadata: {
      applicationVersion: APP_VERSION,
      exportSettings: {},
    },
  };
}

export function serialize(project: Project): string {
  const updated: Project = {
    ...project,
    project: {
      ...project.project,
      updatedAt: new Date().toISOString(),
    },
  };
  return JSON.stringify(updated, null, 2);
}

export interface DeserializeResult {
  project: Project;
  migrationWarnings: string[];
}

/** Reads a project file; 1.0.0 files are migrated to the DS4U entry model. */
export function deserialize(raw: string): DeserializeResult {
  const { project, warnings } = deserializeEntryProject(raw);
  return { project, migrationWarnings: warnings };
}
