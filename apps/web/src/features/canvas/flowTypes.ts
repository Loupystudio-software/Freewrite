/**
 * Which way conversation graphs read (issue #75): links leave an entry from
 * its bottom, right or left side, and enter the next one from the opposite side.
 */
export type GraphFlow = "down" | "right" | "left";

export const GRAPH_FLOWS: { value: GraphFlow; label: string }[] = [
  { value: "down", label: "Top to bottom" },
  { value: "right", label: "Left to right" },
  { value: "left", label: "Right to left" },
];

export function parseGraphFlow(value: unknown): GraphFlow | null {
  return value === "down" || value === "right" || value === "left" ? value : null;
}
