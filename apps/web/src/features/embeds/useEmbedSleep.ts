// Pauses embedded websites nobody is using (#185).
//
// A page can't slow down a frame from another site, but the browser stops
// drawing a frame under `content-visibility: hidden` and slows its timers down,
// without unloading it: scroll position, typed text and sound
// all carry on. (Browsers already do the same for frames scrolled off-screen.)
// The desktop app covers the paused page with a picture of it. The web version
// can't take one, so it only pauses pages too small to read, behind a card.
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import { useSettingsStore } from "../../stores/settingsStore";
import {
  fractionOf,
  IDLE_MS,
  intersect,
  isReadable,
  LOAD_LIMIT_MS,
  pictureFits,
  type Rect,
  sameSpot,
  SETTLE_MS,
} from "./embedIdle";

const TICK_MS = 500;
/** How long the picture stays up after waking, while the page draws again. */
const HANDOVER_MS = 250;

/** What stands in for a paused page. */
export interface EmbedPicture {
  url: string;
  /** Part of the box it shows, in fractions of the box. */
  area: Rect;
}

interface Taken extends EmbedPicture {
  boxWidth: number;
  /** The box's own size: a page resized since needs a new picture. */
  layout: string;
  /** What lay over the page and so is in the picture: if it moves, so must the picture. */
  overlays: Map<Element, Rect>;
}

// The pointer's trail effects would end up in the picture, so wait for it to rest.
let pointerMovedAt = 0;
let watchingPointer = false;
function watchPointer() {
  if (watchingPointer) return;
  watchingPointer = true;
  window.addEventListener("pointermove", () => (pointerMovedAt = performance.now()), { capture: true, passive: true });
}

const rectOf = (el: Element): Rect => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left, top, width, height };
};

/** The part of the box on screen: inside the window and every scrolling or clipping parent. */
function visiblePart(box: HTMLElement, rect: Rect): Rect | null {
  let part = intersect(rect, { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
  for (let el = box.parentElement; el && part; el = el.parentElement) {
    if (getComputedStyle(el).overflow !== "visible") part = intersect(part, rectOf(el));
  }
  return part;
}

/** What lies over the visible part, or null when now is a bad time for a picture. */
function overlaysOver(box: HTMLElement, rect: Rect, part: Rect): Map<Element, Rect> | null {
  const found = new Map<Element, Rect>();
  const cols = 8;
  const rows = 6;
  let covered = 0;
  for (let i = 0; i < cols * rows; i++) {
    const x = part.left + (part.width * ((i % cols) + 0.5)) / cols;
    const y = part.top + (part.height * (Math.floor(i / cols) + 0.5)) / rows;
    const top = document.elementFromPoint(x, y);
    if (!top || box.contains(top) || top.contains(box)) continue;
    const canvasPart = top.closest(".react-flow__node, .react-flow__edge, .react-flow__panel");
    if (!canvasPart) covered++;
    const el = canvasPart ?? top;
    // A handle or grip of the page's own node goes away with the selection.
    if (el.contains(box)) return null;
    if (!found.has(el)) found.set(el, fractionOf(rectOf(el), rect));
  }
  // Dialogs dim everything behind them.
  if (covered > (cols * rows) / 2) return null;
  // Collaborators' cursors let the pointer through, so the search above misses them.
  for (const cursor of document.querySelectorAll(".fw-remote-cursor")) {
    if (intersect(rectOf(cursor), part)) return null;
  }
  return found;
}

export interface EmbedSleep {
  asleep: boolean;
  picture: EmbedPicture | null;
  /** Lets the desktop app find the frame, to see whether it is playing something. */
  frameName: string;
  onLoad: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}

/**
 * Watches one embedded page. `inUse` is for places that know it (a selected
 * canvas node); elsewhere pass undefined, and hovering or focusing counts.
 */
export function useEmbedSleep(
  box: RefObject<HTMLElement>,
  frame: RefObject<HTMLIFrameElement>,
  inUse: boolean | undefined
): EmbedSleep {
  const enabled = useSettingsStore((s) => s.pauseIdleWebsites);
  const frameName = `freewrite-embed-${useId()}`;
  const [asleep, setAsleep] = useState(false);
  const [picture, setPicture] = useState<EmbedPicture | null>(null);
  const hovered = useRef(false);
  const usedNow = useRef(inUse);
  usedNow.current = inUse;
  const loadedAt = useRef<number | null>(null);
  const wakeRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return;
    watchPointer();
    const mountedAt = performance.now();
    let sleeping = false;
    let taken: Taken | null = null;
    let usedAt = mountedAt;
    let settleFrom = mountedAt;
    let lastRect: Rect | null = null;
    let busy = false;
    let gone = false;
    let handover: number | undefined;

    const dropPicture = () => {
      window.clearTimeout(handover);
      if (taken) URL.revokeObjectURL(taken.url);
      taken = null;
    };
    const wake = () => {
      if (!sleeping) return;
      sleeping = false;
      settleFrom = performance.now();
      setAsleep(false);
      handover = window.setTimeout(() => {
        dropPicture();
        setPicture(null);
      }, HANDOVER_MS);
    };
    const sleep = (next: Taken | null) => {
      dropPicture();
      taken = next;
      sleeping = true;
      setPicture(next);
      setAsleep(true);
    };
    const isUsed = () =>
      usedNow.current ?? (hovered.current || (!!frame.current && document.activeElement === frame.current));
    wakeRef.current = () => {
      usedAt = performance.now();
      wake();
    };

    const stillFits = (el: HTMLElement, rect: Rect, visible: Rect | null) => {
      if (!taken) return !isReadable(rect);
      if (taken.layout !== `${el.offsetWidth}x${el.offsetHeight}`) return false;
      if (!pictureFits(taken.area, taken.boxWidth, rect, visible)) return false;
      if (!visible) return true;
      for (const [over, spot] of taken.overlays) {
        if (!over.isConnected || !sameSpot(fractionOf(rectOf(over), rect), spot, rect)) return false;
      }
      return true;
    };

    const tick = async () => {
      const el = box.current;
      if (!el || busy || document.hidden) return;
      const now = performance.now();
      if (isUsed()) {
        wakeRef.current();
        return;
      }
      const rect = rectOf(el);
      if (!rect.width || !rect.height) return;
      const visible = visiblePart(el, rect);
      if (sleeping) {
        if (!stillFits(el, rect, visible)) wake();
        return;
      }
      const still = !!lastRect && sameSpot(fractionOf(rect, lastRect), { left: 0, top: 0, width: 1, height: 1 }, rect);
      lastRect = rect;
      // Off-screen, the browser already pauses the page.
      if (!visible || !still) return;
      const loaded = loadedAt.current ?? (now - mountedAt > LOAD_LIMIT_MS ? mountedAt : null);
      if (loaded === null || now - Math.max(usedAt, loaded) < IDLE_MS || now - settleFrom < SETTLE_MS) return;

      const capture = window.freewriteDesktop?.captureEmbed;
      if (!capture) {
        if (!isReadable(rect)) sleep(null);
        return;
      }
      if (now - pointerMovedAt < 1000) return;
      const overlays = overlaysOver(el, rect, visible);
      if (!overlays) return;
      busy = true;
      try {
        const shot = await capture(
          { x: visible.left, y: visible.top, width: visible.width, height: visible.height },
          frameName
        );
        // Playing a video or music, or the window can't be captured right now.
        if (!shot) {
          settleFrom = performance.now() + 2000;
          return;
        }
        const after = box.current && rectOf(box.current);
        const moved = !after || !sameSpot(fractionOf(after, rect), { left: 0, top: 0, width: 1, height: 1 }, rect);
        if (gone || moved || isUsed()) return;
        const { x, y, width, height } = shot.rect;
        const url = URL.createObjectURL(new Blob([shot.data as BlobPart], { type: "image/jpeg" }));
        sleep({
          url,
          area: fractionOf({ left: x, top: y, width, height }, rect),
          boxWidth: rect.width,
          layout: `${el.offsetWidth}x${el.offsetHeight}`,
          overlays,
        });
      } catch {
        settleFrom = performance.now() + 5000;
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => void tick(), TICK_MS);
    return () => {
      gone = true;
      window.clearInterval(timer);
      dropPicture();
      wakeRef.current = () => {};
      setAsleep(false);
      setPicture(null);
    };
  }, [enabled, box, frame, frameName]);

  // Selecting the node wakes its page at once instead of at the next check,
  // and deselecting starts the idle time.
  useEffect(() => {
    if (inUse !== undefined) wakeRef.current();
  }, [inUse]);

  return {
    asleep,
    picture,
    frameName,
    onLoad: useCallback(() => {
      loadedAt.current = performance.now();
    }, []),
    onPointerEnter: useCallback(() => {
      hovered.current = true;
      if (usedNow.current === undefined) wakeRef.current();
    }, []),
    onPointerLeave: useCallback(() => {
      hovered.current = false;
    }, []),
  };
}
