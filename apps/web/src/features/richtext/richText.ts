/**
 * Parses the styling tags of a dialogue line for previews (issue #74):
 * TextMeshPro rich text (<b>, <i>, <color=...>...) and Dialogue System for
 * Unity markup ([a], [em1], [var=...], [lua(...)]...). The text itself is
 * never changed; unknown tags stay as written.
 *
 * Pure module (no React), tested by scripts/test-richtext.cjs.
 */

export interface RichStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** CSS color from <color=...>. */
  color?: string;
  /** CSS color from <mark=...>. */
  mark?: string;
  script?: "sup" | "sub";
  /** Relative font size from <size=...>, 1 = normal, clamped for previews. */
  scale?: number;
  transform?: "uppercase" | "lowercase" | "smallcaps";
  /** DS4U emphasis setting, 1 to 4. */
  emphasis?: number;
}

export type RichSegment =
  | { kind: "text"; text: string; style: RichStyle }
  /** A tag that stands for something at runtime (variable, Lua, portrait, menu directive). */
  | {
      kind: "token";
      label: string;
      title: string;
      style: RichStyle;
      /** Only instructs the dialogue UI: prints nothing when the line is played. */
      directive?: true;
    };

/** TMP color names (the subset TMP accepts by name). */
const NAMED_COLORS = new Set([
  "black", "blue", "green", "orange", "purple", "red", "white", "yellow",
]);

/** A CSS color for a TMP color value, or null when it isn't one. */
export function tmpColor(value: string): string | null {
  const v = value.trim().replace(/^["']|["']$/g, "");
  if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return v;
  if (NAMED_COLORS.has(v.toLowerCase())) return v.toLowerCase();
  return null;
}

/** Font scale for a TMP size value: 150%, 1.5em, or a point size against a 36 pt base. */
function sizeScale(value: string): number | undefined {
  const v = value.trim();
  let scale: number | undefined;
  let m: RegExpMatchArray | null;
  if ((m = v.match(/^([+-]?\d*\.?\d+)%$/))) scale = parseFloat(m[1]) / 100;
  else if ((m = v.match(/^([+-]?\d*\.?\d+)em$/))) scale = parseFloat(m[1]);
  else if ((m = v.match(/^\+(\d*\.?\d+)(px)?$/))) scale = 1 + parseFloat(m[1]) / 36;
  else if ((m = v.match(/^-(\d*\.?\d+)(px)?$/))) scale = 1 - parseFloat(m[1]) / 36;
  else if ((m = v.match(/^(\d*\.?\d+)(px)?$/))) scale = parseFloat(m[1]) / 36;
  if (scale === undefined || !isFinite(scale)) return undefined;
  return Math.min(1.6, Math.max(0.6, scale));
}

/** TMP tags that toggle a style, by name. */
const TMP_STYLE: Record<string, (value: string | undefined) => RichStyle | null> = {
  b: () => ({ bold: true }),
  i: () => ({ italic: true }),
  u: () => ({ underline: true }),
  s: () => ({ strike: true }),
  strikethrough: () => ({ strike: true }),
  sup: () => ({ script: "sup" }),
  sub: () => ({ script: "sub" }),
  uppercase: () => ({ transform: "uppercase" }),
  allcaps: () => ({ transform: "uppercase" }),
  lowercase: () => ({ transform: "lowercase" }),
  smallcaps: () => ({ transform: "smallcaps" }),
  color: (v) => {
    const c = v ? tmpColor(v) : null;
    return c ? { color: c } : null;
  },
  mark: (v) => {
    const c = v ? tmpColor(v) : null;
    return c ? { mark: c } : null;
  },
  size: (v) => {
    const s = v ? sizeScale(v) : undefined;
    return s ? { scale: s } : null;
  },
};

/**
 * TMP tags with no visible effect in a small preview (layout, fonts,
 * animation hooks). They are hidden, and their closing tags too.
 */
const TMP_HIDDEN = new Set([
  "font", "font-weight", "material", "alpha", "align", "cspace", "indent", "line-height",
  "line-indent", "link", "margin", "margin-left", "margin-right", "mspace", "nobr", "pos",
  "rotate", "space", "style", "voffset", "width", "gradient", "page", "noparse",
]);

/** DS4U menu/display directives: shown as a small token, they don't print. */
const DS_DIRECTIVES: Record<string, string> = {
  f: "Forces the response menu",
  auto: "Picks this response automatically",
  nosubtitle: "No subtitle for this line",
};

interface StackEntry {
  name: string;
  style: RichStyle;
}

const TAG = /<(\/?)([a-z][a-z-]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^>]*))?\s*\/?>|\[(\/?)([a-z]+\d*)(?:\s*=\s*([^\]]*))?\]|\[lua\(([\s\S]*?)\)\]/gi;

/** Splits a dialogue line into styled text and tokens. */
export function parseRichText(input: string): RichSegment[] {
  const out: RichSegment[] = [];
  const stack: StackEntry[] = [];
  // [a] without a closing tag italicizes the rest of the line (DS4U); with one, it's a span.
  let current: RichStyle = {};

  const restyle = () => {
    current = {};
    for (const e of stack) current = { ...current, ...e.style };
  };
  const pushText = (text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === "text" && sameStyle(last.style, current)) last.text += text;
    else out.push({ kind: "text", text, style: current });
  };
  const open = (name: string, style: RichStyle) => {
    stack.push({ name, style });
    restyle();
  };
  const close = (name: string): boolean => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].name === name) {
        stack.splice(i, 1);
        restyle();
        return true;
      }
    }
    return false;
  };

  let pos = 0;
  TAG.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAG.exec(input))) {
    const before = input.slice(pos, m.index);
    let handled = true;

    if (m[7] !== undefined) {
      // [lua(code)]
      pushText(before);
      out.push({ kind: "token", label: "lua", title: `Lua: ${m[7]}`, style: current });
    } else if (m[2] !== undefined) {
      // <tag>, <tag=value>, </tag>
      const closing = m[1] === "/";
      const name = m[2].toLowerCase();
      const value = m[3]?.replace(/^["']|["']$/g, "");
      pushText(before);
      if (name === "br") {
        pushText("\n");
      } else if (name === "sprite") {
        out.push({ kind: "token", label: "sprite", title: `Sprite ${value ?? ""}`.trim(), style: current });
      } else if (TMP_STYLE[name]) {
        if (closing) handled = close(`<${name}`);
        else {
          const style = TMP_STYLE[name](value);
          if (style) open(`<${name}`, style);
          else handled = false;
        }
      } else if (TMP_HIDDEN.has(name)) {
        // no visible effect
      } else {
        handled = false;
      }
      if (!handled) pushText(m[0]);
    } else {
      // [tag], [tag=value], [/tag]
      const closing = m[4] === "/";
      const name = m[5].toLowerCase();
      const value = m[6]?.trim();
      pushText(before);
      const em = name.match(/^em([1-4])$/);
      if (name === "a") {
        if (closing) handled = close("[a");
        else open("[a", { italic: true });
      } else if (em) {
        if (closing) handled = close(`[${name}`);
        else open(`[${name}`, { emphasis: Number(em[1]) });
      } else if (closing) {
        handled = false;
      } else if (name === "var" && value) {
        const prompt = value.startsWith("?");
        const variable = prompt ? value.slice(1) : value;
        out.push({
          kind: "token",
          label: prompt ? `?${variable}` : variable,
          title: prompt ? `Asks the player for "${variable}"` : `Value of variable "${variable}"`,
          style: current,
          ...(prompt && { directive: true as const }),
        });
      } else if ((name === "pic" || name === "pica" || name === "picc") && value) {
        out.push({ kind: "token", label: `${name} ${value}`, title: `Portrait ${value}`, style: current, directive: true });
      } else if ((name === "position" || name === "panel") && value) {
        out.push({ kind: "token", label: `${name} ${value}`, title: `${name === "position" ? "Response button" : "Subtitle panel"} ${value}`, style: current, directive: true });
      } else if (DS_DIRECTIVES[name] && value === undefined) {
        out.push({ kind: "token", label: name, title: DS_DIRECTIVES[name], style: current, directive: true });
      } else {
        handled = false;
      }
      if (!handled) pushText(m[0]);
    }
    pos = m.index + m[0].length;
  }
  pushText(input.slice(pos));
  return out;
}

/** True when the line has any tag the preview renders. */
export function hasRichTags(input: string): boolean {
  const segs = parseRichText(input);
  return segs.length !== 1 || segs[0].kind !== "text" || segs[0].text !== input;
}

/**
 * A line as the player sees it: styled text without the directives ([pic=1],
 * [position=2], [var=?Name]...), nor the extra space each one would leave behind.
 */
export function parsePlayedText(input: string): RichSegment[] {
  const out: RichSegment[] = [];
  let removed = false;
  for (const seg of parseRichText(input)) {
    if (seg.kind === "token" && seg.directive) {
      removed = true;
      continue;
    }
    if (removed && seg.kind === "text") {
      const last = out[out.length - 1];
      const afterSpace = !last || (last.kind === "text" && /\s$/.test(last.text));
      const text = afterSpace ? seg.text.replace(/^ /, "") : seg.text;
      if (text) out.push({ ...seg, text });
    } else {
      out.push(seg);
    }
    removed = false;
  }
  return out;
}

/** Characters shown on screen: tags count for nothing, a token counts as one. */
export function visibleLength(segments: RichSegment[]): number {
  return segments.reduce((n, seg) => n + (seg.kind === "text" ? seg.text.length : 1), 0);
}

/** The first `count` visible characters, styles kept. Never cuts an emoji in half. */
export function sliceVisible(segments: RichSegment[], count: number): RichSegment[] {
  const out: RichSegment[] = [];
  let left = count;
  for (const seg of segments) {
    if (left <= 0) break;
    if (seg.kind === "token" || seg.text.length <= left) {
      out.push(seg);
      left -= seg.kind === "token" ? 1 : seg.text.length;
      continue;
    }
    const splitsPair = /[\uD800-\uDBFF]/.test(seg.text[left - 1]);
    out.push({ ...seg, text: seg.text.slice(0, splitsPair ? left + 1 : left) });
    break;
  }
  return out;
}

function sameStyle(a: RichStyle, b: RichStyle): boolean {
  const ka = Object.keys(a) as (keyof RichStyle)[];
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}
