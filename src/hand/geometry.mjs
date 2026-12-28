// Pure coordinate contract for the hand layer (follows brain_eye_hand docs/ARCHITECTURE.md §3).
// All hand coordinates are (u, v) in [0, 1] relative to the game window CLIENT area (top-left origin).
// Pixel conversion happens ONLY here; Win32 wrappers just supply the physical client rect.

export const HAND_GEOMETRY_SCHEMA = 1;

export function inUnitRange(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
}

export function validateUV(u, v) {
  if (!inUnitRange(u) || !inUnitRange(v)) {
    const err = new Error(`(u,v) phải trong [0,1] — nhận (${u}, ${v})`);
    err.code = "target_out_of_bounds";
    throw err;
  }
  return { u, v };
}

/** Validate a client rect object {left, top, width, height} in physical screen pixels. */
export function validateClient(client) {
  if (!client || !Number.isFinite(client.left) || !Number.isFinite(client.top) || !(client.width > 0) || !(client.height > 0)) {
    const err = new Error("Client rect không hợp lệ");
    err.code = "invalid_client_rect";
    err.details = { client };
    throw err;
  }
  return client;
}

/** (u,v) in client area -> integer screen pixel inside client bounds. */
export function uvToScreen(client, u, v) {
  validateClient(client);
  validateUV(u, v);
  const x = Math.min(client.left + client.width - 1, Math.max(client.left, client.left + Math.floor(u * client.width)));
  const y = Math.min(client.top + client.height - 1, Math.max(client.top, client.top + Math.floor(v * client.height)));
  return { x, y };
}

/** Screen pixel -> (u,v) center-of-pixel normalized coordinate (inverse of uvToScreen within 1 px). */
export function screenToUV(client, x, y) {
  validateClient(client);
  return {
    u: Math.max(0, Math.min(1, (x - client.left + 0.5) / client.width)),
    v: Math.max(0, Math.min(1, (y - client.top + 0.5) / client.height)),
  };
}

/** Optional stale-frame check: expected client size from the eye frame must match current client size. */
export function assertFrameMatches(frameClient, currentClient) {
  if (!frameClient) return true;
  const fw = frameClient.width, fh = frameClient.height;
  const cw = currentClient?.width, ch = currentClient?.height;
  if (fw !== cw || fh !== ch) {
    const err = new Error(`Stale frame: frame ${fw}x${fh} != client hiện tại ${cw}x${ch}`);
    err.code = "stale_frame";
    err.details = { expected: [fw, fh], actual: [cw, ch] };
    throw err;
  }
  return true;
}

export function aspectOf(width, height) {
  const g = (a, b) => (b ? g(b, a % b) : a);
  const d = g(width, height) || 1;
  return `${Math.round(width / d)}:${Math.round(height / d)}`;
}

export function profileFingerprint({ game = "tft", width, height, hudScale = 100 } = {}) {
  return { game, aspect: width && height ? aspectOf(width, height) : "unknown", hud_scale: hudScale };
}

/** Round-trip self-test points (center + near corners) for calibration sanity checks. */
export function selfTestPoints(client) {
  validateClient(client);
  const uvs = [
    [0.5, 0.5],
    [0.02, 0.02],
    [0.98, 0.02],
    [0.02, 0.98],
    [0.98, 0.98],
  ];
  return uvs.map(([u, v]) => {
    const p = uvToScreen(client, u, v);
    const back = screenToUV(client, p.x, p.y);
    return { u, v, pixel: p, back, errorPx: [Math.abs(back.u * client.width - u * client.width), Math.abs(back.v * client.height - v * client.height)] };
  });
}
