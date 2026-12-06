import type { NodeTypes } from "@xyflow/react";
import { StartNodeComponent } from "./StartNode";
import { EntryNodeComponent } from "./EntryNode";
import { GroupNodeComponent } from "./GroupNode";
import { NoteNodeComponent } from "./NoteNode";
import { JumpNodeComponent } from "./JumpNode";

/** Canvas node types: DS4U entries (start, entry, player, group), notes, and jump stubs. */
export const nodeTypes: NodeTypes = {
  start: StartNodeComponent,
  entry: EntryNodeComponent,
  player: EntryNodeComponent,
  group: GroupNodeComponent,
  note: NoteNodeComponent,
  jump: JumpNodeComponent,
};
