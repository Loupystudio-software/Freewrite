import { findMatches, type TextSearch, type TextTarget } from "@freewrite/core";
import { isMotionReduced } from "../motion/motion";

export interface HighlightRequest {
  target: TextTarget;
  /** The text the match is in, and which of its identical twins it is. */
  text: string;
  twin: number;
  /** Which match of the text is the current one. */
  index: number;
  search: TextSearch;
}

type Field = HTMLInputElement | HTMLTextAreaElement;

const HIGHLIGHT = "fw-search";
/** How often the page is looked over again (fields appear, React redraws them). */
const LOOKUP_MS = 200;

/** Typography and box of a field, copied so the marks land on its letters. */
const COPIED = [
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariant", "fontStretch", "fontFeatureSettings", "letterSpacing",
  "wordSpacing", "lineHeight", "textTransform", "textIndent", "textAlign", "tabSize", "direction",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
] as const;

const byId = (attr: string, id: string) => `[${attr}="${CSS.escape(id)}"]`;

/** Where the target's fields are edited. */
function fieldRoot(target: TextTarget): Element | null {
  switch (target.type) {
    case "actor":
    case "item":
    case "variable":
    case "luaFunction":
    case "sequencerCommand":
    case "sequenceShortcut":
      return [...document.querySelectorAll(".fw-modal-panel")].pop() ?? null;
    case "section":
      return document.querySelector(byId("data-section-id", target.id));
    default:
      return document.querySelector('[data-search-root="inspector"]');
  }
}

/** Where the target's text is shown outside of fields. */
function textRoot(target: TextTarget): Element | null {
  switch (target.type) {
    case "node":
    case "boardItem":
      return document.querySelector(`.react-flow__node${byId("data-id", target.id)}`);
    case "section":
      return document.querySelector(byId("data-section-id", target.id));
    case "variable":
      return document.querySelector(byId("data-variable-id", target.id));
    default:
      return null;
  }
}

function findField({ target, text, twin }: HighlightRequest): Field | null {
  const wanted = text.replace(/\r\n?/g, "\n");
  const same = [...(fieldRoot(target)?.querySelectorAll<Field>("input, textarea") ?? [])].filter((f) => f.value === wanted);
  return same[twin] ?? same[0] ?? null;
}

function textRanges(root: Element, search: TextSearch): Range[] {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) =>
    n.parentElement?.closest("textarea, select, script, style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  );
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    for (const m of findMatches((n as Text).data, search)) {
      const r = document.createRange();
      r.setStart(n, m.start);
      r.setEnd(n, m.end);
      ranges.push(r);
    }
  }
  return ranges;
}

/** The part of a field that its scrolling parents let through. */
function visibleBox(field: Field): DOMRect | null {
  const r = field.getBoundingClientRect();
  let { left, top, right, bottom } = r;
  for (let p = field.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowY === "visible") continue;
    const c = p.getBoundingClientRect();
    left = Math.max(left, c.left);
    top = Math.max(top, c.top);
    right = Math.min(right, c.right);
    bottom = Math.min(bottom, c.bottom);
  }
  return right - left > 2 && bottom - top > 2 ? new DOMRect(left, top, right - left, bottom - top) : null;
}

/**
 * Marks a match in the editors until the returned function is called: the
 * words in a field (with an overlay on top of it, since a field's text can't
 * be styled), and wherever the same text is shown on the canvas or in a page.
 * Nothing is focused or selected, so a stray key can't replace the text.
 */
export function highlightMatch(request: HighlightRequest): () => void {
  const { target, search, index } = request;
  const overlay = document.createElement("div");
  overlay.className = "fw-search-overlay";
  overlay.setAttribute("aria-hidden", "true");
  const inner = document.createElement("div");
  overlay.append(inner);
  document.body.append(overlay);

  let field: Field | null = null;
  let drawn = "";
  let scrolledTo: Element | null = null;
  let lastLookup = -Infinity;
  let frame = 0;
  const behavior: ScrollBehavior = isMotionReduced() ? "auto" : "smooth";

  const draw = (f: Field) => {
    const css = getComputedStyle(f);
    for (const p of COPIED) inner.style[p] = css[p];
    const singleLine = f instanceof HTMLInputElement;
    inner.style.whiteSpace = singleLine ? "pre" : "pre-wrap";
    // An input centers its line; give the copy the same height to sit in.
    if (singleLine) inner.style.lineHeight = `${f.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)}px`;
    inner.replaceChildren();
    let at = 0;
    findMatches(f.value, search).forEach((m, i) => {
      const mark = document.createElement("mark");
      mark.textContent = f.value.slice(m.start, m.end);
      if (i === index) mark.dataset.current = "";
      inner.append(f.value.slice(at, m.start), mark);
      at = m.end;
    });
    // The extra space keeps a last empty line as tall as in the field.
    inner.append(f.value.slice(at) + " ");
  };

  const lookup = () => {
    const found = findField(request);
    if (found !== field) {
      field = found;
      drawn = "";
    }
    const root = textRoot(target);
    const ranges = root ? textRanges(root, search) : [];
    if (typeof Highlight !== "undefined" && CSS.highlights) {
      if (ranges.length) CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
      else CSS.highlights.delete(HIGHLIGHT);
    }
    // Bring it into view once; after that the user is free to scroll away.
    // On a canvas the view moves by itself, so only its fields are scrolled to.
    const onCanvas = target.type === "node" || target.type === "boardItem";
    const place = field ?? (onCanvas ? null : ranges[0]?.startContainer.parentElement ?? null);
    if (place && !scrolledTo) {
      scrolledTo = place;
      place.scrollIntoView({ block: "center", behavior });
      if (field) {
        draw(field);
        inner.style.width = `${field.offsetWidth}px`;
        const mark = inner.querySelector<HTMLElement>("mark[data-current]");
        if (mark) {
          field.scrollTop = Math.max(0, mark.offsetTop - field.clientHeight / 2);
          field.scrollLeft = Math.max(0, mark.offsetLeft - field.clientWidth / 2);
        }
      }
    }
  };

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    if (now - lastLookup > LOOKUP_MS || (field && !field.isConnected)) {
      lastLookup = now;
      lookup();
    }
    const box = field && visibleBox(field);
    // Hidden under a dialog or a folded panel: no marks floating over it.
    const top = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    if (!field || !box || top !== field) {
      overlay.style.display = "none";
      return;
    }
    const r = field.getBoundingClientRect();
    const state = `${field.value}\0${field.clientWidth}x${field.clientHeight}`;
    if (state !== drawn) {
      drawn = state;
      draw(field);
    }
    overlay.style.display = "";
    overlay.style.left = `${box.x}px`;
    overlay.style.top = `${box.y}px`;
    overlay.style.width = `${box.width}px`;
    overlay.style.height = `${box.height}px`;
    const css = getComputedStyle(field);
    const scrollbar = field.offsetWidth - field.clientWidth - parseFloat(css.borderLeftWidth) - parseFloat(css.borderRightWidth);
    inner.style.width = field instanceof HTMLInputElement ? "max-content" : `${field.offsetWidth - scrollbar}px`;
    inner.style.transform = `translate(${r.left - box.x - field.scrollLeft}px, ${r.top - box.y - field.scrollTop}px)`;
  };
  frame = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(frame);
    overlay.remove();
    CSS.highlights?.delete(HIGHLIGHT);
  };
}
