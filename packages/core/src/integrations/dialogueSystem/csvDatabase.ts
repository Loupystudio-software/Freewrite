import { v4 as uuidv4 } from "uuid";
import type { Actor } from "../../models/actor.js";
import type { Variable } from "../../models/variable.js";
import { ENTRY_SCHEMA_VERSION, type EntryConversation as Conversation, type EntryProject as Project } from "../../models/entry.js";
import { parseCSVRows } from "./csvUtils.js";

/** The database part of an import; entryImport.ts fills in entries and links. */
export interface ImportedDatabase {
  project: Project;
  warnings: string[];
}

/**
 * Reads the database, actors, variables and conversation headers of a DS4U
 * CSV export. Conversations come back with no entries.
 */
export function readDialogueSystemCSVDatabase(csvText: string): ImportedDatabase {
  const warnings: string[] = [];
  const rows = parseCSVRows(csvText);

  let projectName = "Imported Dialogue System";
  let projectAuthor = "";
  let projectDescription = "";

  const actors: Actor[] = [];
  const actorExternalMap = new Map<number, string>(); // extId -> internal uuid

  const variables: Variable[] = [];
  const conversations: Conversation[] = [];
  const convExternalMap = new Map<number, Conversation>(); // extId -> Conversation

  let currentSection = "";
  let sectionHeaderRow: string[] = [];

  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    if (row.length === 0 || (row.length === 1 && row[0].trim() === "")) {
      i++;
      continue;
    }

    const firstCell = row[0].trim();

    // Section detection
    if (firstCell.startsWith("Database Name")) {
      currentSection = "Database";
      sectionHeaderRow = row;
      i++;
      if (i < rows.length) {
        const dataRow = rows[i];
        projectName = dataRow[0] || projectName;
        projectAuthor = dataRow[2] || "";
        projectDescription = dataRow[3] || "";
      }
      i++;
      continue;
    }

    if (firstCell.startsWith("Global User Script")) {
      currentSection = "GlobalScript";
      i += 2; // skip header and script body
      continue;
    }

    if (firstCell.startsWith("Actors ID")) {
      currentSection = "Actors";
      sectionHeaderRow = row;
      i++;
      // Skip type definition row (e.g. "Number,Text,Text...")
      if (i < rows.length && rows[i][0]?.trim().toLowerCase() === "number") {
        i++;
      }
      continue;
    }

    if (firstCell.startsWith("Items ID")) {
      currentSection = "Items";
      sectionHeaderRow = row;
      i++;
      if (i < rows.length && rows[i][0]?.trim().toLowerCase() === "number") i++;
      continue;
    }

    if (firstCell.startsWith("Locations ID")) {
      currentSection = "Locations";
      sectionHeaderRow = row;
      i++;
      if (i < rows.length && rows[i][0]?.trim().toLowerCase() === "number") i++;
      continue;
    }

    if (firstCell.startsWith("Variables ID")) {
      currentSection = "Variables";
      sectionHeaderRow = row;
      i++;
      if (i < rows.length && rows[i][0]?.trim().toLowerCase() === "number") i++;
      continue;
    }

    if (firstCell.startsWith("Conversations ID")) {
      currentSection = "Conversations";
      sectionHeaderRow = row;
      i++;
      if (i < rows.length && rows[i][0]?.trim().toLowerCase() === "number") i++;
      continue;
    }

    if (firstCell.startsWith("DialogueEntries")) {
      currentSection = "";
      sectionHeaderRow = row;
      i++;
      if (i < rows.length && (rows[i][0]?.trim().toLowerCase() === "text" || rows[i][1]?.trim().toLowerCase() === "number")) {
        i++;
      }
      continue;
    }

    if (firstCell.startsWith("OutgoingLinks") || row[1]?.trim() === "OriginConvID") {
      currentSection = "";
      sectionHeaderRow = row;
      i++;
      if (i < rows.length && rows[i][1]?.trim().toLowerCase() === "number") i++;
      continue;
    }

    // Process data rows based on section
    if (currentSection === "Actors") {
      const extId = parseInt(row[0]);
      if (!isNaN(extId)) {
        const actorName = row[5] || `Actor ${extId}`;
        const desc = row[7] || "";
        const isPlayer = row[8]?.toLowerCase() === "true";
        const portrait = row[1] || null;

        const internalId = uuidv4();
        actorExternalMap.set(extId, internalId);

        actors.push({
          id: internalId,
          externalId: extId,
          name: actorName,
          description: desc,
          isPlayer,
          pictures: [],
          portrait,
          color: isPlayer ? "#10b981" : "#3b82f6",
          fields: [],
          metadata: {},
        });
      }
    } else if (currentSection === "Variables") {
      const extId = parseInt(row[0]);
      if (!isNaN(extId)) {
        const varName = row[1] || `Variable_${extId}`;
        const rawVal = row[2] || "";
        const typeStr = (row[3] || "").toLowerCase();
        const desc = row[4] || "";

        let varType: "boolean" | "number" | "string" = "string";
        let initialValue: boolean | number | string = rawVal;

        if (typeStr === "boolean") {
          varType = "boolean";
          initialValue = rawVal.toLowerCase() === "true";
        } else if (typeStr === "number") {
          varType = "number";
          initialValue = isNaN(Number(rawVal)) ? 0 : Number(rawVal);
        }

        variables.push({
          id: uuidv4(),
          externalId: extId,
          name: varName,
          type: varType,
          initialValue,
          description: desc,
        });
      }
    } else if (currentSection === "Conversations") {
      const extId = parseInt(row[0]);
      if (!isNaN(extId)) {
        const title = row[1] || `Conversation ${extId}`;
        const desc = row[2] || "";
        const actorExtId = parseInt(row[3]);
        const conversantExtId = parseInt(row[4]);

        const conv: Conversation = {
          id: uuidv4(),
          externalId: extId,
          title,
          description: desc,
          actorId: !isNaN(actorExtId) ? actorExternalMap.get(actorExtId) ?? null : null,
          conversantId: !isNaN(conversantExtId)
            ? actorExternalMap.get(conversantExtId) ?? null
            : null,
          entries: [],
          links: [],
          notes: [],
          frames: [],
          fields: [],
          metadata: {},
        };

        conversations.push(conv);
        convExternalMap.set(extId, conv);
      }
    }

    i++;
  }

  const now = new Date().toISOString();
  const project: Project = {
    format: "freewrite",
    schemaVersion: ENTRY_SCHEMA_VERSION,
    project: {
      id: uuidv4(),
      name: projectName,
      description: projectDescription,
      author: projectAuthor,
      createdAt: now,
      updatedAt: now,
    },
    actors,
    conversations,
    variables,
    items: [],
    locations: [],
    documents: [],
    moodboards: [],
    relationshipGraphs: [],
    pictureFiles: {},
    relationshipStyles: [],
    lua: { customFunctions: [], enabledPacks: [] },
    sequencer: { enabledPacks: [], customCommands: [], shortcuts: [] },
    metadata: {
      applicationVersion: "0.1.0",
      exportSettings: {
        source: "PixelCrushers_CSV",
      },
    },
  };

  return { project, warnings };
}
