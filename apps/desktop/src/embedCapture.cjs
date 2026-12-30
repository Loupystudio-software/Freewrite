// Pictures of embedded websites, shown while the page itself is paused (#185).

// Runs inside the embedded page. Silent looping videos are decoration, and
// silent ones that started on their own are too; anything else that plays is
// being watched or listened to.
const IS_PLAYING = `[...document.querySelectorAll("video, audio")].some((m) =>
  !m.paused && !m.ended && ((!m.muted && m.volume > 0) || (!m.loop && navigator.userActivation.hasBeenActive)))`;

function withTimeout(promise, ms, fallback) {
  let timer;
  return Promise.race([promise, new Promise((resolve) => (timer = setTimeout(resolve, ms, fallback)))]).finally(() =>
    clearTimeout(timer)
  );
}

/** Whether an embedded page, or a player inside it, is playing something. */
async function isPlaying(contents, frameName) {
  const frame = contents.mainFrame.framesInSubtree.find((f) => f.name === frameName);
  // A page can rename its own frame. Then any sound at all counts.
  if (!frame) return contents.isCurrentlyAudible();
  const answers = await Promise.all(
    frame.framesInSubtree.map((f) => withTimeout(f.executeJavaScript(IS_PLAYING).catch(() => false), 1000, false))
  );
  return answers.some((playing) => playing === true);
}

/**
 * Takes a picture of part of the page (in its CSS pixels). Null while the
 * frame plays something or when there is nothing to capture.
 */
async function captureEmbed(contents, rect, frameName) {
  const sides = rect && [rect.x, rect.y, rect.width, rect.height];
  if (!sides || !sides.every(Number.isFinite) || rect.width < 1 || rect.height < 1) return null;
  if (await isPlaying(contents, String(frameName))) return null;
  // Whole window pixels inside the asked part, so no neighbour shows at the edges.
  const zoom = contents.getZoomFactor();
  const x = Math.ceil(rect.x * zoom);
  const y = Math.ceil(rect.y * zoom);
  const width = Math.floor((rect.x + rect.width) * zoom) - x;
  const height = Math.floor((rect.y + rect.height) * zoom) - y;
  if (width < 1 || height < 1) return null;
  const image = await contents.capturePage({ x, y, width, height });
  if (image.isEmpty()) return null;
  return { data: image.toJPEG(90), rect: { x: x / zoom, y: y / zoom, width: width / zoom, height: height / zoom } };
}

module.exports = { captureEmbed };
