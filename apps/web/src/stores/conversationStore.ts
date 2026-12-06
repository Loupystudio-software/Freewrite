import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import type {
  AnyDialogueNode,
  Connection,
  Conversation,
} from "@freewrite/core";
import { useProjectStore } from "./projectStore";
import { useDocumentStore } from "./documentStore";
import { collaborationManager } from "../features/collaboration/collaborationManager";

interface ConversationStoreState {
  activeConversationId: string | null;
  selectedNodeId: string | null;
  /** Link selected on the canvas, edited in the inspector. */
  selectedConnectionId: string | null;
  /** Node the canvas should scroll to once it is rendered (e.g. from the warning list). */
  focusNodeId: string | null;

  openConversation: (id: string) => void;
  closeConversation: () => void;
  setSelectedNodeId: (id: string | null) => void;
  setSelectedConnectionId: (id: string | null) => void;
  /** Open a conversation, select one of its nodes and ask the canvas to center on it. */
  focusNode: (conversationId: string, nodeId: string) => void;
  clearFocusNode: () => void;

  createConversation: (title: string) => string;
  renameConversation: (id: string, title: string) => void;
  deleteConversation: (id: string) => void;

  addNode: (type: AnyDialogueNode["type"], position: { x: number; y: number }) => string;
  updateNode: (nodeId: string, patch: Partial<AnyDialogueNode>) => void;
  removeNode: (nodeId: string) => void;
  moveNode: (nodeId: string, position: { x: number; y: number }) => void;

  addConnection: (sourceNodeId: string, targetNodeId: string) => void;
  removeConnection: (connectionId: string) => void;
  updateConnection: (connectionId: string, patch: Partial<Connection>) => void;
  setStartNode: (nodeId: string | null) => void;
}

function createDefaultNode(
  type: AnyDialogueNode["type"],
  position: { x: number; y: number }
): AnyDialogueNode {
  const id = uuidv4();
  const base = { id, position, metadata: {} };

  switch (type) {
    case "start":
      return { ...base, type: "start", label: "Start" };
    case "dialogue":
      return {
        ...base,
        type: "dialogue",
        speakerId: null,
        conversantId: null,
        menuText: "",
        dialogueText: "Enter dialogue here...",
        conditions: [],
        actions: [],
        conditionsString: "",
        script: "",
        sequence: "",
        falseConditionAction: "Block",
        priority: "Normal",
        fields: [],
      };
    case "player_response":
      return {
        ...base,
        type: "player_response",
        speakerId: null,
        conversantId: null,
        responseText: "Option text...",
        menuText: "",
        conditions: [],
        actions: [],
        conditionsString: "",
        script: "",
        sequence: "",
        falseConditionAction: "Block",
        priority: "Normal",
        fields: [],
      };
    case "condition":
      return {
        ...base,
        type: "condition",
        expression: "variable == true",
      };
    case "action":
      return {
        ...base,
        type: "action",
        actionType: "set_variable",
        parameters: {},
      };
    case "end":
      return { ...base, type: "end", label: "End" };
    case "comment":
      return { ...base, type: "comment", text: "Note / comment..." };
  }
}

/** Sends one conversation's current metadata to collaborators. */
function syncConversationById(id: string): void {
  const conv = useProjectStore.getState().project?.conversations.find((c) => c.id === id);
  if (conv) collaborationManager.syncConversation(conv);
}

export const useConversationStore = create<ConversationStoreState>((set, get) => ({
  activeConversationId: null,
  selectedNodeId: null,
  selectedConnectionId: null,
  focusNodeId: null,

  openConversation: (id) => {
    set({ activeConversationId: id, selectedNodeId: null, selectedConnectionId: null });
    useDocumentStore.getState().setViewMode("canvas");
    collaborationManager.updatePresence({
      activeConversationId: id,
      selectedNodeId: null,
    });
  },

  closeConversation: () => {
    set({ activeConversationId: null, selectedNodeId: null, selectedConnectionId: null });
    collaborationManager.updatePresence({
      activeConversationId: null,
      selectedNodeId: null,
    });
  },

  setSelectedNodeId: (id) => {
    set({ selectedNodeId: id, selectedConnectionId: null });
    const { activeConversationId } = get();
    collaborationManager.updatePresence({
      activeConversationId,
      selectedNodeId: id,
    });
  },

  focusNode: (conversationId, nodeId) => {
    if (get().activeConversationId !== conversationId) {
      get().openConversation(conversationId);
    } else {
      useDocumentStore.getState().setViewMode("canvas");
    }
    get().setSelectedNodeId(nodeId);
    set({ focusNodeId: nodeId });
  },

  clearFocusNode: () => set({ focusNodeId: null }),

  createConversation: (title) => {
    const id = uuidv4();
    const project = useProjectStore.getState().project;
    const playerActor = project?.actors.find((a) => a.isPlayer) ?? null;
    const npcActor = project?.actors.find((a) => !a.isPlayer) ?? null;

    const startId = uuidv4();
    const dialogueId = uuidv4();
    const endId = uuidv4();

    const newConv: Conversation = {
      id,
      title: title.trim() || "New Conversation",
      description: "",
      actorId: playerActor?.id ?? null,
      conversantId: npcActor?.id ?? null,
      priority: "Normal",
      startNodeId: startId,
      nodes: [
        {
          id: startId,
          externalId: 0,
          type: "start",
          label: "Start",
          position: { x: 100, y: 180 },
          metadata: {},
        },
        {
          id: dialogueId,
          externalId: 1,
          type: "dialogue",
          position: { x: 380, y: 180 },
          speakerId: npcActor?.id ?? null,
          conversantId: playerActor?.id ?? null,
          menuText: "",
          dialogueText: "Hello! Edit this dialogue...",
          conditions: [],
          actions: [],
          conditionsString: "",
          script: "",
          sequence: "",
          falseConditionAction: "Block",
          priority: "Normal",
          fields: [],
          metadata: {},
        },
        {
          id: endId,
          externalId: 2,
          type: "end",
          label: "End",
          position: { x: 700, y: 180 },
          metadata: {},
        },
      ],
      connections: [
        {
          id: uuidv4(),
          sourceNodeId: startId,
          targetNodeId: dialogueId,
          conditions: [],
          conditionsString: "",
          priority: 0,
          metadata: {},
        },
        {
          id: uuidv4(),
          sourceNodeId: dialogueId,
          targetNodeId: endId,
          conditions: [],
          conditionsString: "",
          priority: 0,
          metadata: {},
        },
      ],
      fields: [],
      metadata: {},
    };

    useProjectStore.getState().addConversation(newConv);
    set({ activeConversationId: id, selectedNodeId: null });

    collaborationManager.syncConversation(newConv);
    collaborationManager.updatePresence({
      activeConversationId: id,
      selectedNodeId: null,
    });

    return id;
  },

  renameConversation: (id, title) => {
    useProjectStore.getState().updateConversation(id, { title });
    syncConversationById(id);
  },

  deleteConversation: (id) => {
    const { activeConversationId } = get();
    useProjectStore.getState().removeConversation(id);
    if (activeConversationId === id) {
      set({ activeConversationId: null, selectedNodeId: null });
      collaborationManager.updatePresence({
        activeConversationId: null,
        selectedNodeId: null,
      });
    }
    collaborationManager.removeConversation(id);
  },

  addNode: (type, position) => {
    const { activeConversationId } = get();
    if (!activeConversationId) return "";

    const project = useProjectStore.getState().project;
    const conv = project?.conversations.find((c) => c.id === activeConversationId);
    if (!conv) return "";

    const newNode = createDefaultNode(type, position);
    const updatedNodes = [...conv.nodes, newNode];
    const patch: Partial<Conversation> = { nodes: updatedNodes };

    if (newNode.type === "start" && !conv.startNodeId) {
      patch.startNodeId = newNode.id;
    }

    useProjectStore.getState().updateConversation(activeConversationId, patch);
    set({ selectedNodeId: newNode.id });

    // Sync node to Y.Doc
    collaborationManager.syncNode(activeConversationId, newNode);
    collaborationManager.updatePresence({
      activeConversationId,
      selectedNodeId: newNode.id,
    });

    return newNode.id;
  },

  updateNode: (nodeId, patch) => {
    const { activeConversationId } = get();
    if (!activeConversationId) return;

    const project = useProjectStore.getState().project;
    const conv = project?.conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    let targetNode: AnyDialogueNode | null = null;
    const updatedNodes = conv.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const updated = { ...node, ...patch } as AnyDialogueNode;
      targetNode = updated;
      return updated;
    });

    useProjectStore.getState().updateConversation(activeConversationId, {
      nodes: updatedNodes,
    });

    // Sync node to Y.Doc
    if (targetNode) {
      collaborationManager.syncNode(activeConversationId, targetNode);
    }
  },

  removeNode: (nodeId) => {
    const { activeConversationId, selectedNodeId } = get();
    if (!activeConversationId) return;

    const project = useProjectStore.getState().project;
    const conv = project?.conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    const updatedNodes = conv.nodes.filter((node) => node.id !== nodeId);
    const updatedConns = conv.connections.filter(
      (conn) => conn.sourceNodeId !== nodeId && conn.targetNodeId !== nodeId
    );

    const patch: Partial<Conversation> = {
      nodes: updatedNodes,
      connections: updatedConns,
    };

    if (conv.startNodeId === nodeId) {
      const nextStart = updatedNodes.find((n) => n.type === "start");
      patch.startNodeId = nextStart ? nextStart.id : null;
    }

    useProjectStore.getState().updateConversation(activeConversationId, patch);

    if (selectedNodeId === nodeId) {
      set({ selectedNodeId: null });
      collaborationManager.updatePresence({
        activeConversationId,
        selectedNodeId: null,
      });
    }

    // Sync removal to Y.Doc
    collaborationManager.removeNode(activeConversationId, nodeId);
  },

  moveNode: (nodeId, position) => {
    const { activeConversationId } = get();
    if (!activeConversationId) return;

    const project = useProjectStore.getState().project;
    const conv = project?.conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    let targetNode: AnyDialogueNode | null = null;
    const updatedNodes = conv.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const updated = { ...node, position };
      targetNode = updated;
      return updated;
    });

    useProjectStore.getState().updateConversation(activeConversationId, {
      nodes: updatedNodes,
    });

    // Sync position to Y.Doc
    if (targetNode) {
      collaborationManager.syncNode(activeConversationId, targetNode);
    }
  },

  addConnection: (sourceNodeId, targetNodeId) => {
    const { activeConversationId } = get();
    if (!activeConversationId) return;

    const project = useProjectStore.getState().project;
    const conv = project?.conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    const exists = conv.connections.some(
      (c) => c.sourceNodeId === sourceNodeId && c.targetNodeId === targetNodeId
    );
    if (exists) return;

    const newConn: Connection = {
      id: uuidv4(),
      sourceNodeId,
      targetNodeId,
      priority: 0,
      conditions: [],
      conditionsString: "",
      metadata: {},
    };

    useProjectStore.getState().updateConversation(activeConversationId, {
      connections: [...conv.connections, newConn],
    });

    // Sync connection to Y.Doc
    collaborationManager.syncConnection(activeConversationId, newConn);
  },

  setSelectedConnectionId: (id) => {
    set({ selectedConnectionId: id, selectedNodeId: null });
    const { activeConversationId } = get();
    collaborationManager.updatePresence({ activeConversationId, selectedNodeId: null });
  },

  updateConnection: (connectionId, patch) => {
    const { activeConversationId } = get();
    if (!activeConversationId) return;
    const conv = useProjectStore.getState().project?.conversations.find((c) => c.id === activeConversationId);
    const existing = conv?.connections.find((c) => c.id === connectionId);
    if (!conv || !existing) return;
    const updated = { ...existing, ...patch };
    useProjectStore.getState().updateConversation(activeConversationId, {
      connections: conv.connections.map((c) => (c.id === connectionId ? updated : c)),
    });
    collaborationManager.syncConnection(activeConversationId, updated);
  },

  removeConnection: (connectionId) => {
    const { activeConversationId } = get();
    if (!activeConversationId) return;

    const project = useProjectStore.getState().project;
    const conv = project?.conversations.find((c) => c.id === activeConversationId);
    if (!conv) return;

    const updatedConns = conv.connections.filter((c) => c.id !== connectionId);
    useProjectStore.getState().updateConversation(activeConversationId, {
      connections: updatedConns,
    });

    // Sync removal to Y.Doc
    collaborationManager.removeConnection(activeConversationId, connectionId);
  },

  setStartNode: (nodeId) => {
    const { activeConversationId } = get();
    if (!activeConversationId) return;
    useProjectStore.getState().updateConversation(activeConversationId, {
      startNodeId: nodeId,
    });
    syncConversationById(activeConversationId);
  },
}));
