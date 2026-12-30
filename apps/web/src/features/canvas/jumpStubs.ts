/**
 * Conversation links on the canvas (#186): a link into another conversation
 * ends in a small node of its own. It sits beside its source entry until
 * someone moves it; from then on its position is kept in the link's metadata.
 * Canvas only: exporters never read it.
 */
import type { Conversation, Link } from "@freewrite/core";
import type { GraphFlow } from "./flowTypes";

type Point = { x: number; y: number };

const POSITION_KEY = "canvasPosition";
const ID_PREFIX = "jump:";

/** Canvas node id of a link's stub. */
export function jumpNodeId(linkId: string): string {
  return ID_PREFIX + linkId;
}

/** Where the stub of a link into another conversation sits, relative to its source entry. */
export function jumpOffset(flow: GraphFlow, index: number): Point {
  switch (flow) {
    case "right":
      return { x: 330, y: 20 + index * 56 };
    case "left":
      return { x: -260, y: 20 + index * 56 };
    default:
      return { x: 300, y: 110 + index * 56 };
  }
}

/** Where someone put the link's stub, or null while it is placed automatically. */
export function savedJumpPosition(link: Pick<Link, "metadata">): Point | null {
  const p = link.metadata?.[POSITION_KEY] as Partial<Point> | null | undefined;
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x!, y: p.y! } : null;
}

export function withJumpPosition(link: Link, position: Point): Link {
  return { ...link, metadata: { ...link.metadata, [POSITION_KEY]: { x: position.x, y: position.y } } };
}

export interface JumpStub {
  /** Canvas node id. */
  id: string;
  link: Link;
  position: Point;
}

/** The stubs of a conversation: one per link into another conversation. */
export function jumpStubs(conv: Pick<Conversation, "id" | "entries" | "links">, flow: GraphFlow): JumpStub[] {
  const perSource = new Map<string, number>();
  const entries = new Map(conv.entries.map((e) => [e.id, e]));
  const stubs: JumpStub[] = [];
  for (const link of conv.links) {
    if (!link.destConversationId || link.destConversationId === conv.id) continue;
    const source = entries.get(link.sourceEntryId);
    if (!source) continue;
    // Moved stubs keep their slot, so the others don't shift when one is dragged away.
    const n = perSource.get(source.id) ?? 0;
    perSource.set(source.id, n + 1);
    const offset = jumpOffset(flow, n);
    stubs.push({
      id: jumpNodeId(link.id),
      link,
      position: savedJumpPosition(link) ?? { x: source.position.x + offset.x, y: source.position.y + offset.y },
    });
  }
  return stubs;
}

/**
 * Drops the stubs that need no position of their own from a move: those still
 * placed automatically whose source entry moves along, since they follow it.
 */
export function withoutFollowingStubs(links: Link[], positions: Record<string, Point>): Record<string, Point> {
  const out = { ...positions };
  for (const link of links) {
    if (positions[link.sourceEntryId] && !savedJumpPosition(link)) delete out[jumpNodeId(link.id)];
  }
  return out;
}
