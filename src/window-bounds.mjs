// Keep the overlay inside a display's work area when displays change.
export function clampToWorkArea(bounds, area) {
  if (!bounds || !area) return bounds;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  const maxX = area.x + area.width - width;
  const maxY = area.y + area.height - height;
  return {
    x: Math.round(Math.max(area.x, Math.min(bounds.x, maxX))),
    y: Math.round(Math.max(area.y, Math.min(bounds.y, maxY))),
    width: Math.round(width),
    height: Math.round(height),
  };
}
