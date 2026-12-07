import {
  LINK_PRIORITIES,
  getStartEntry,
  isPlayerEntry,
  type Entry,
  type EntryConversation,
  type EntryProject,
  type Link,
} from "../models/entry.js";
import { createVariableEnvironment, type VariableEnvironment, type VariableValue } from "./variables.js";
import { DS4ULuaRuntime } from "./luaEngine.js";
import { luaIndex } from "../lua/wizard.js";

/**
 * Conversation simulator for the DS4U entry model (schema 2.0.0).
 *
 * Follows the Dialogue System for Unity's rules:
 *  - links are tried by priority level, High first; the first level that
 *    yields any valid entry wins;
 *  - an entry is valid when its Conditions are true; a false entry is
 *    skipped (Block) or its own links are evaluated in its place (Passthrough);
 *  - group entries are never shown: when valid, their links are evaluated in
 *    their place, and their Script runs if the conversation passes through;
 *  - NPC entries take precedence over player entries; player entries make up
 *    the response menu;
 *  - links can lead into another conversation;
 *  - the conversation ends when no link is valid.
 */

export type EntryStepType = "start" | "dialogue" | "player_response" | "action" | "group" | "jump" | "end";

export interface EntrySimulationChoice {
  targetNodeId: string;
  conversationId: string;
  menuText: string;
  responseText: string;
  speakerId: string | null;
  conversantId?: string | null;
  enabled?: boolean;
}

export interface EntrySimulationHistoryEntry {
  stepIndex: number;
  nodeId: string;
  conversationId: string;
  nodeType: EntryStepType;
  speakerName?: string;
  speakerId?: string | null;
  conversantName?: string;
  conversantId?: string | null;
  text?: string;
  menuText?: string;
  sequence?: string;
  executedActions?: string[];
  alerts?: string[];
  timestamp: number;
}

export type EntrySimulationStatus = "idle" | "running" | "waiting_for_choice" | "ended";

export interface EntrySimulationState {
  status: EntrySimulationStatus;
  conversationId: string;
  currentNodeId: string | null;
  currentNode: Entry | null;
  currentSpeakerName: string;
  currentConversantName: string;
  availableChoices: EntrySimulationChoice[];
  history: EntrySimulationHistoryEntry[];
  variables: VariableEnvironment;
  alerts: string[];
  error?: string;
}

export interface EntrySimulationOptions {
  /** DS4U "Always Force Response Menu": show a menu for a single player entry. Default true. */
  alwaysForceResponseMenu?: boolean;
  /** Safety stop for loops of entries with no text. Default 500. */
  maxAutoSteps?: number;
}

/** A valid entry found while evaluating links, with the groups passed on the way. */
interface Candidate {
  conv: EntryConversation;
  entry: Entry;
  via: { conv: EntryConversation; entry: Entry }[];
}

export class EntrySimulationEngine {
  private project: EntryProject;
  private conv: EntryConversation;
  private state: EntrySimulationState;
  private lua: DS4ULuaRuntime;
  private options: Required<EntrySimulationOptions>;

  /** Next NPC entries, waiting for next(). */
  private pending: Candidate[] = [];
  private pendingRandom: "any" | "noDuplicate" | undefined;
  private offered: Candidate[] = [];
  private lastRandomPick = new Map<string, string>();

  constructor(
    project: EntryProject,
    conversationId: string,
    initialVariableOverrides?: Record<string, VariableValue>,
    options: EntrySimulationOptions = {}
  ) {
    const conv = project.conversations.find((c) => c.id === conversationId);
    if (!conv) throw new Error(`Conversation ${conversationId} not found.`);
    this.project = project;
    this.conv = conv;
    this.options = { alwaysForceResponseMenu: true, maxAutoSteps: 500, ...options };

    this.lua = new DS4ULuaRuntime(project);
    if (initialVariableOverrides) {
      for (const [k, v] of Object.entries(initialVariableOverrides)) this.lua.setVariable(k, v);
    }

    this.state = {
      status: "idle",
      conversationId: conv.id,
      currentNodeId: null,
      currentNode: null,
      currentSpeakerName: "",
      currentConversantName: "",
      availableChoices: [],
      history: [],
      variables: createVariableEnvironment(project.variables, initialVariableOverrides),
      alerts: [],
    };
  }

  public getLuaRuntime(): DS4ULuaRuntime {
    return this.lua;
  }

  public getState(): EntrySimulationState {
    return {
      ...this.state,
      availableChoices: [...this.state.availableChoices],
      history: [...this.state.history],
      variables: { ...this.state.variables },
      alerts: [...this.state.alerts],
    };
  }

  public setVariable(nameOrId: string, value: VariableValue): void {
    this.state.variables[nameOrId] = value;
    const found = this.project.variables.find((v) => v.id === nameOrId || v.name === nameOrId);
    if (found) {
      this.state.variables[found.id] = value;
      this.state.variables[found.name] = value;
      this.lua.setVariable(found.name, value);
    } else {
      this.lua.setVariable(nameOrId, value);
    }
  }

  public start(): EntrySimulationState {
    const start = getStartEntry(this.conv);
    this.state.history = [];
    this.state.alerts = [];
    this.state.error = undefined;
    if (!start) {
      this.finish("Conversation has no START entry.");
      return this.getState();
    }
    this.state.status = "running";
    this.enterConversation(this.conv, false);
    this.play({ conv: this.conv, entry: start, via: [] });
    return this.getState();
  }

  /** Plays the next NPC entry. */
  public next(): EntrySimulationState {
    if (this.state.status !== "running") return this.getState();
    this.continueWith(this.pending, this.pendingRandom);
    return this.getState();
  }

  /** Picks a response from the menu. */
  public choose(targetNodeId: string): EntrySimulationState {
    if (this.state.status !== "waiting_for_choice") return this.getState();
    const pick = this.offered.find((c) => c.entry.id === targetNodeId);
    if (!pick) {
      this.state.error = `Choice ${targetNodeId} is not on the menu.`;
      return this.getState();
    }
    this.state.availableChoices = [];
    this.offered = [];
    this.state.status = "running";
    this.play(pick);
    return this.getState();
  }

  // -------------------------------------------------------------------------

  private continueWith(npc: Candidate[], random: "any" | "noDuplicate" | undefined, sourceId?: string): void {
    if (npc.length === 0) {
      this.finish();
      return;
    }
    this.play(this.pick(npc, random, sourceId ?? this.state.currentNodeId ?? ""));
  }

  private pick(cands: Candidate[], random: "any" | "noDuplicate" | undefined, sourceId: string): Candidate {
    if (!random || cands.length < 2) return cands[0];
    let pool = cands;
    if (random === "noDuplicate") {
      const last = this.lastRandomPick.get(sourceId);
      const filtered = cands.filter((c) => c.entry.id !== last);
      if (filtered.length) pool = filtered;
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.lastRandomPick.set(sourceId, chosen.entry.id);
    return chosen;
  }

  /**
   * Plays an entry, then evaluates its links: NPC entries wait for next(),
   * player entries open the menu, nothing ends the conversation. Entries with
   * no text continue on their own.
   */
  private play(first: Candidate): void {
    let current: Candidate | null = first;
    for (let steps = 0; current; steps++) {
      if (steps > this.options.maxAutoSteps) {
        this.finish(`Stopped after ${this.options.maxAutoSteps} entries with no text (loop?).`);
        return;
      }
      for (const g of current.via) {
        if (g.conv.id !== this.conv.id) this.enterConversation(g.conv, true);
        this.runEntry(g.conv, g.entry, "group");
      }
      if (current.conv.id !== this.conv.id) this.enterConversation(current.conv, true);

      const { entry } = current;
      const isPlayer = isPlayerEntry(entry, current.conv, this.project.actors);
      const silent = entry.kind === "start" || !entry.dialogueText.trim();
      const type: EntryStepType =
        entry.kind === "start" ? "start" : isPlayer && !silent ? "player_response" : silent ? "action" : "dialogue";
      const random = this.runEntry(current.conv, entry, type);

      const { npc, player } = this.evaluateLinks(current.conv, entry);
      if (npc.length === 0 && player.length === 0) {
        this.finish();
        return;
      }
      if (npc.length > 0) {
        if (silent) {
          current = this.pick(npc, random, entry.id);
          continue;
        }
        this.pending = npc;
        this.pendingRandom = random;
        this.state.status = "running";
        return;
      }
      if (player.length === 1 && !this.options.alwaysForceResponseMenu) {
        current = player[0];
        continue;
      }
      this.offer(player);
      return;
    }
  }

  /** Runs an entry's script and records it. Returns a RandomizeNextEntry() request. */
  private runEntry(conv: EntryConversation, entry: Entry, type: EntryStepType): "any" | "noDuplicate" | undefined {
    const speaker = this.actorName(entry.actorId ?? conv.actorId);
    const conversant = this.actorName(entry.conversantId ?? (entry.actorId && entry.actorId !== conv.actorId ? conv.actorId : conv.conversantId));
    this.state.currentNodeId = entry.id;
    this.state.currentNode = entry;
    if (type !== "group") {
      this.state.currentSpeakerName = speaker;
      this.state.currentConversantName = conversant;
    }
    this.lua.setConversationContext(
      this.actorName(conv.actorId) || speaker,
      this.actorName(conv.conversantId) || conversant,
      speaker
    );

    let alerts: string[] = [];
    let random: "any" | "noDuplicate" | undefined;
    if (entry.script.trim()) {
      const res = this.lua.executeScript(entry.script);
      random = this.lua.takeRandomizeRequest();
      if (res.alerts.length) {
        alerts = res.alerts;
        this.state.alerts.push(...alerts);
      }
      if (!res.success && res.error) this.state.error = `Script error in entry ${entry.externalId ?? entry.id}: ${res.error}`;
    }
    this.syncVariables();

    const text = type === "dialogue" || type === "player_response" ? this.lua.evaluateText(entry.dialogueText) : entry.script.trim();
    this.push({
      nodeId: entry.id,
      conversationId: conv.id,
      nodeType: type,
      speakerName: speaker,
      speakerId: entry.actorId ?? conv.actorId,
      conversantName: conversant,
      conversantId: entry.conversantId,
      text,
      menuText: entry.menuText,
      sequence: entry.sequence,
      alerts,
    });
    this.lua.setSimStatus(conv.externalId ?? conv.id, entry.externalId ?? entry.id, "WasDisplayed");
    return random;
  }

  private offer(player: Candidate[]): void {
    this.offered = player;
    this.state.status = "waiting_for_choice";
    this.state.availableChoices = player.map((c) => {
      this.lua.setSimStatus(c.conv.externalId ?? c.conv.id, c.entry.externalId ?? c.entry.id, "WasOffered");
      const response = this.lua.evaluateText(c.entry.dialogueText);
      return {
        targetNodeId: c.entry.id,
        conversationId: c.conv.id,
        menuText: c.entry.menuText ? this.lua.evaluateText(c.entry.menuText) : response,
        responseText: response,
        speakerId: c.entry.actorId ?? c.conv.actorId,
        conversantId: c.entry.conversantId,
        enabled: true,
      };
    });
  }

  /** DS4U link evaluation from an entry, highest priority level first. */
  public evaluateLinks(conv: EntryConversation, entry: Entry): { npc: Candidate[]; player: Candidate[] } {
    return this.evaluateFrom(conv, entry, [], new Set([entry.id]));
  }

  private evaluateFrom(
    conv: EntryConversation,
    entry: Entry,
    via: Candidate["via"],
    visited: Set<string>
  ): { npc: Candidate[]; player: Candidate[] } {
    const links = conv.links.filter((l) => l.sourceEntryId === entry.id);
    for (let level = LINK_PRIORITIES.length - 1; level >= 0; level--) {
      const npc: Candidate[] = [];
      const player: Candidate[] = [];
      for (const link of links.filter((l) => l.priority === LINK_PRIORITIES[level])) {
        const dest = this.resolve(conv, link);
        // START is only a target from another conversation (a DS4U link to that
        // conversation); its own conversation never loops back into it.
        if (!dest || (dest.entry.kind === "start" && dest.conv.id === conv.id) || visited.has(dest.entry.id)) continue;
        const passed = this.check(dest.conv, dest.entry);
        if (dest.entry.kind === "group" || (!passed && dest.entry.falseConditionAction === "Passthrough")) {
          if (dest.entry.kind === "group" && !passed) continue;
          const nextVia = dest.entry.kind === "group" ? [...via, dest] : via;
          const inner = this.evaluateFrom(dest.conv, dest.entry, nextVia, new Set([...visited, dest.entry.id]));
          npc.push(...inner.npc);
          player.push(...inner.player);
          continue;
        }
        if (!passed) continue;
        const cand = { ...dest, via };
        if (isPlayerEntry(dest.entry, dest.conv, this.project.actors)) player.push(cand);
        else npc.push(cand);
      }
      if (npc.length || player.length) return { npc, player };
    }
    return { npc: [], player: [] };
  }

  private resolve(conv: EntryConversation, link: Link): { conv: EntryConversation; entry: Entry } | null {
    const destConv = link.destConversationId
      ? this.project.conversations.find((c) => c.id === link.destConversationId)
      : conv;
    const entry = destConv?.entries.find((e) => e.id === link.destEntryId);
    return destConv && entry ? { conv: destConv, entry } : null;
  }

  private check(conv: EntryConversation, entry: Entry): boolean {
    if (!entry.conditions.trim()) return true;
    if (conv.id !== this.conv.id) this.lua.setActiveConversation(conv.externalId ?? conv.id);
    const res = this.lua.evaluateCondition(entry.conditions);
    if (conv.id !== this.conv.id) this.lua.setActiveConversation(this.conv.externalId ?? this.conv.id);
    return res.passed;
  }

  private enterConversation(conv: EntryConversation, record: boolean): void {
    this.conv = conv;
    this.state.conversationId = conv.id;
    this.lua.setActiveConversation(conv.externalId ?? conv.id);
    if (record) {
      this.push({ nodeId: getStartEntry(conv)?.id ?? conv.id, conversationId: conv.id, nodeType: "jump", text: conv.title });
    }
  }

  private finish(error?: string): void {
    this.state.status = "ended";
    this.state.availableChoices = [];
    this.pending = [];
    this.offered = [];
    if (error) this.state.error = error;
    this.push({ nodeId: this.state.currentNodeId ?? "", conversationId: this.conv.id, nodeType: "end", text: error ? "Stopped" : "" });
  }

  private push(step: Omit<EntrySimulationHistoryEntry, "stepIndex" | "timestamp">): void {
    this.state.history.push({ ...step, stepIndex: this.state.history.length, timestamp: Date.now() });
  }

  private syncVariables(): void {
    for (const [k, v] of Object.entries(this.lua.getAllVariables())) {
      this.state.variables[k] = v;
      const found = this.project.variables.find((x) => x.name === k || luaIndex(x.name) === k);
      if (found) {
        this.state.variables[found.id] = v;
        this.state.variables[found.name] = v;
      }
    }
  }

  private actorName(id: string | null | undefined): string {
    if (!id) return "";
    const actor = this.project.actors.find((a) => a.id === id);
    if (!actor) return "";
    return this.lua.getActorDisplayName(actor.name) ?? actor.name;
  }
}
