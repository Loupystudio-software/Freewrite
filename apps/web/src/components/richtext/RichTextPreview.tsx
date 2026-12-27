import React, { useMemo } from "react";
import { parseRichText, type RichSegment, type RichStyle } from "../../features/richtext/richText";

/**
 * DS4U emphasis settings live in the Unity database; the preview uses
 * Chat Mapper's defaults in spirit: em1 strong, then red, green, blue.
 */
const EMPHASIS_CLASS: Record<number, string> = {
  1: "font-semibold text-fw-text",
  2: "font-semibold text-red-400",
  3: "font-semibold text-green-400",
  4: "font-semibold text-blue-400",
};

function styleClass(style: RichStyle): string {
  return [
    style.bold && "font-bold",
    style.italic && "italic",
    style.underline && "underline",
    style.strike && "line-through",
    style.transform === "uppercase" && "uppercase",
    style.transform === "lowercase" && "lowercase",
    style.emphasis && EMPHASIS_CLASS[style.emphasis],
  ]
    .filter(Boolean)
    .join(" ");
}

function styleCss(style: RichStyle): React.CSSProperties | undefined {
  const css: React.CSSProperties = {};
  if (style.color) css.color = style.color;
  if (style.mark) css.backgroundColor = style.mark;
  if (style.scale) css.fontSize = `${style.scale}em`;
  if (style.transform === "smallcaps") css.fontVariant = "small-caps";
  if (style.script) {
    css.verticalAlign = style.script === "sup" ? "super" : "sub";
    css.fontSize = "0.75em";
  }
  return Object.keys(css).length ? css : undefined;
}

function Segment({ seg }: { seg: RichSegment }) {
  if (seg.kind === "token") {
    return (
      <span
        className="mx-px inline-block rounded border border-fw-border bg-fw-bg/60 px-1 align-baseline font-mono text-[9px] leading-tight text-fw-muted not-italic"
        title={seg.title}
      >
        {seg.label}
      </span>
    );
  }
  const className = styleClass(seg.style);
  const css = styleCss(seg.style);
  if (!className && !css) return <>{seg.text}</>;
  return (
    <span className={className || undefined} style={css}>
      {seg.text}
    </span>
  );
}

/** Parsed segments, for callers that filter or cut them first (the simulator). */
export function RichSegments({ segments }: { segments: RichSegment[] }) {
  return (
    <>
      {segments.map((seg, i) => (
        <Segment key={i} seg={seg} />
      ))}
    </>
  );
}

/**
 * A dialogue line with its TextMeshPro and DS4U tags rendered (issue #74).
 * Display only: the stored text keeps its tags.
 */
export function RichTextPreview({ text }: { text: string }) {
  const segments = useMemo(() => parseRichText(text), [text]);
  if (segments.length === 1 && segments[0].kind === "text" && segments[0].text === text) return <>{text}</>;
  return <RichSegments segments={segments} />;
}
