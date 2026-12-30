import { XMLParser } from "fast-xml-parser";
import { v4 as uuidv4 } from "uuid";
import type { Actor } from "../../models/actor.js";
import type { Variable } from "../../models/variable.js";
import { ENTRY_SCHEMA_VERSION, type EntryConversation as Conversation, type EntryProject as Project } from "../../models/entry.js";
import type { ImportedDatabase } from "./csvDatabase.js";

/**
 * Reads the project info, actors, variables and conversation headers of a
 * Chat Mapper XML file. Conversations come back with no entries.
 */
export function readChatMapperXMLDatabase(xmlText: string): ImportedDatabase {
  const warnings: string[] = [];
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    isArray: (name) => {
      return ["Actor", "Variable", "Conversation", "DialogEntry", "Link", "Field"].includes(name);
    },
  });

  const parsed = parser.parse(xmlText);
  const root = parsed.ChatMapperProject;
  if (!root) {
    throw new Error("Invalid Chat Mapper XML: Missing <ChatMapperProject> root element.");
  }

  const projectName = root.Title || "Imported Chat Mapper Project";
  const projectAuthor = root.Author || "";
  const projectDesc = root.Description || "";

  const actors: Actor[] = [];
  const actorExternalMap = new Map<number, string>(); // extId -> internal uuid

  const rawActors = root.Actors?.Actor || [];
  for (const a of rawActors) {
    const extId = parseInt(a["@_ID"]);
    const internalId = uuidv4();
    if (!isNaN(extId)) {
      actorExternalMap.set(extId, internalId);
    }

    let isPlayer = false;
    let desc = "";

    const fields = a.Fields?.Field || [];
    for (const f of fields) {
      if (f["@_Name"] === "IsPlayer") {
        isPlayer = String(f["#text"]).toLowerCase() === "true";
      } else if (f["@_Name"] === "Description") {
        desc = String(f["#text"] || "");
      }
    }

    actors.push({
      id: internalId,
      externalId: !isNaN(extId) ? extId : null,
      name: a["@_Name"] || `Actor_${extId}`,
      description: desc,
      isPlayer,
      pictures: [],
      portrait: null,
      color: isPlayer ? "#10b981" : "#3b82f6",
      fields: [],
      metadata: {},
    });
  }

  const variables: Variable[] = [];
  const rawVars = root.Variables?.Variable || [];
  for (const v of rawVars) {
    const extId = parseInt(v["@_ID"]);
    const rawType = (v["@_Type"] || "").toLowerCase();
    const rawDefault = v["@_Default"] !== undefined ? v["@_Default"] : "";
    const name = String(v["#text"] || `Variable_${extId}`);

    let varType: "boolean" | "number" | "string" = "string";
    let initialValue: boolean | number | string = rawDefault;

    if (rawType === "boolean") {
      varType = "boolean";
      initialValue = String(rawDefault).toLowerCase() === "true";
    } else if (rawType === "number") {
      varType = "number";
      initialValue = isNaN(Number(rawDefault)) ? 0 : Number(rawDefault);
    }

    variables.push({
      id: uuidv4(),
      externalId: !isNaN(extId) ? extId : null,
      name,
      type: varType,
      initialValue,
      description: "",
    });
  }

  const conversations: Conversation[] = [];
  const rawConvs = root.Conversations?.Conversation || [];

  for (const c of rawConvs) {
    const extConvId = parseInt(c["@_ID"]);
    const convId = uuidv4();
    const convTitle = c["@_Title"] || `Conversation ${extConvId}`;

    const conv: Conversation = {
      id: convId,
      externalId: !isNaN(extConvId) ? extConvId : null,
      title: convTitle,
      description: "",
      actorId: null,
      conversantId: null,
      entries: [],
      links: [],
      notes: [],
      frames: [],
      fields: [],
      metadata: {},
    };

    conversations.push(conv);
  }

  const now = new Date().toISOString();
  const project: Project = {
    format: "freewrite",
    schemaVersion: ENTRY_SCHEMA_VERSION,
    project: {
      id: uuidv4(),
      name: projectName,
      description: projectDesc,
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
        source: "ChatMapper_XML",
      },
    },
  };

  return { project, warnings };
}
