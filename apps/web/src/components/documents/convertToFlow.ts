import { newRecordFields } from "../../features/fields/fieldPresets";
import { v4 as uuidv4 } from "uuid";
import type { Conversation, Entry, Link, Project } from "@freewrite/core";
import { findActorByName } from "../../features/naming/actorNames";
import { newEntry } from "../../stores/conversationStore";

/**
 * Articy:Draft-style "Convert Document to Flow":
 * Parses a screenplay/text section into a new conversation: a START entry,
 * one entry per line (player lines spoken by the player actor), linked in order.
 */
export function convertSectionToConversation(
  sectionTitle: string,
  content: string,
  project: Project
): Conversation {
  const convId = uuidv4();
  const start = newEntry({ kind: "start", externalId: 0, position: { x: 80, y: 180 } });
  const entries: Entry[] = [start];
  const links: Link[] = [];
  const playerActor = project.actors.find((a) => a.isPlayer) ?? null;
  const npcActor = project.actors.find((a) => !a.isPlayer) ?? null;

  const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
  let prevNodeId = start.id;
  let xOffset = 340;
  let pendingStageNote = "";

  for (const line of lines) {
    if (line.startsWith("(") && line.endsWith(")")) {
      pendingStageNote = pendingStageNote
        ? `${pendingStageNote} ${line}`
        : line;
      continue;
    }

    const colonIdx = line.indexOf(":");
    let speakerRaw = "Narrator";
    let text = line;

    if (colonIdx > 0 && colonIdx < 32) {
      speakerRaw = line.slice(0, colonIdx).trim();
      text = line.slice(colonIdx + 1).trim();
    }

    const matchedActor = findActorByName(project.actors, speakerRaw);
    const isPlayer =
      speakerRaw.toUpperCase() === "PLAYER" ||
      speakerRaw.startsWith(">") ||
      Boolean(matchedActor?.isPlayer);

    const entry = newEntry({
      externalId: entries.length,
      actorId: matchedActor?.id ?? (isPlayer ? playerActor?.id : null) ?? null,
      dialogueText: text || "...",
      description: pendingStageNote,
      position: { x: xOffset, y: 180 },
    });
    entries.push(entry);
    links.push({ id: uuidv4(), sourceEntryId: prevNodeId, destConversationId: null, destEntryId: entry.id, priority: "Normal", metadata: {} });
    const nodeId = entry.id;

    prevNodeId = nodeId;
    xOffset += 280;
    pendingStageNote = "";
  }

  return {
    id: convId,
    title: sectionTitle.trim() || "Converted Scene",
    description: "Converted from Narrative Document screenplay section.",
    actorId: playerActor?.id ?? null,
    conversantId: npcActor?.id ?? null,
    entries,
    links,
    notes: [],
    frames: [],
    fields: newRecordFields("conversation"),
    metadata: {},
  };
}
