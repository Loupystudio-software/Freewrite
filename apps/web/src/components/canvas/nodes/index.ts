import type { NodeTypes } from "@xyflow/react";
import { StartNodeComponent } from "./StartNode";
import { EntryNodeComponent } from "./EntryNode";
import { GroupNodeComponent } from "./GroupNode";
import { NoteNodeComponent } from "./NoteNode";
import { JumpNodeComponent } from "./JumpNode";
import { FrameNodeComponent } from "./FrameNode";

/** Canvas node types: DS4U entries (start, entry, player, group), notes, node groups (frame) and jump stubs. */
export const nodeTypes: NodeTypes = {
  start: StartNodeComponent,
  entry: EntryNodeComponent,
  player: EntryNodeComponent,
  group: GroupNodeComponent,
  note: NoteNodeComponent,
  jump: JumpNodeComponent,
  frame: FrameNodeComponent,
};
