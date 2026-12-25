// Choose which desktopCapturer source to read, and whether the overlay needs
// to hide first. Window sources never contain our overlay, so hiding is only
// needed for a screen capture (where the overlay would be baked into the image).
// Case-sensitive on purpose: the project folder window "tft - File Explorer" must never match.
export const TFT_WINDOW_RE = /^(?:TFT|Teamfight Tactics|League of Legends)\b/;
export const OUR_WINDOW_RE = /quân sư|quan su/i;

function hasImage(source) {
  if (!source?.thumbnail) return false;
  return typeof source.thumbnail.isEmpty === "function" ? !source.thumbnail.isEmpty() : true;
}

export function pickCaptureSource(sources, { displayId = null, tftRe = TFT_WINDOW_RE, ourRe = OUR_WINDOW_RE } = {}) {
  const list = Array.isArray(sources) ? sources : [];
  const tftWin = list.find(
    (s) => String(s?.id || "").startsWith("window:") && tftRe.test((s.name || "").trim()) && !ourRe.test(s.name || "")
  );
  if (hasImage(tftWin)) return { source: tftWin, grabbedFrom: "tft-window" };

  const screens = list.filter((s) => String(s?.id || "").startsWith("screen:"));
  const exact = displayId != null ? screens.find((s) => s.display_id !== "" && String(s.display_id) === String(displayId)) : null;
  let screen = exact;
  if (!screen && screens.length) {
    const noneNamed = screens.every((s) => !s.display_id);
    // Electron on Windows without DirectX leaves display_id empty: there the
    // first screen is the only safe fallback. With names present but no match,
    // refuse instead of guessing another display.
    if (noneNamed || screens.length === 1) screen = screens[0];
  }
  if (hasImage(screen)) return { source: screen, grabbedFrom: "screen" };
  return { source: null, grabbedFrom: null };
}

// The share stream runs around 24 fps; wait a little after hiding so the next
// capture cannot contain a stale frame with the overlay still in it.
export function hideOverlayDelay(grabbedFrom) {
  return grabbedFrom === "tft-window" ? 0 : 120;
}
