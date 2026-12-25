/** The part of a diagram that is on screen, in diagram units. */
export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The whole diagram, centred in a screen area of cw × ch pixels. */
export function fitView(W: number, H: number, cw: number, ch: number): View {
  const s = Math.min(cw / W, ch / H);
  return { x: (W - cw / s) / 2, y: (H - ch / s) / 2, w: cw / s, h: ch / s };
}

/**
 * The view a diagram opens with. Large screens show all of it. On a phone that would make the text
 * unreadable, so the diagram fills the screen instead, starting at `focus` (the selected equipment).
 */
export function openingView(W: number, H: number, cw: number, ch: number, focus?: { x: number; y: number }): View {
  if (cw >= 640 && ch >= 420) return fitView(W, H, cw, ch);
  const s = Math.min(1, Math.max(cw / W, ch / H));
  const w = cw / s;
  const h = ch / s;
  const place = (at: number, len: number, total: number) => (len >= total ? (total - len) / 2 : clamp(at - len / 2, 0, total - len));
  return { x: place(focus?.x ?? 0, w, W), y: place(focus?.y ?? 0, h, H), w, h };
}

/** Zoom by `k` (below 1 is closer) and keep the diagram point `at` where it is on screen. */
export function zoomAt(o: View, k: number, at: { x: number; y: number }, W: number): View {
  // A tall phone screen needs a view much wider than the diagram's share of it, so never force a zoom in.
  const w = clamp(o.w * k, Math.min(o.w, W * 0.2), Math.max(o.w, W * 1.2));
  const r = w / o.w;
  return { x: at.x - (at.x - o.x) * r, y: at.y - (at.y - o.y) * r, w, h: o.h * r };
}

/** Keep the middle of the view on the diagram, so it cannot be dragged off the screen. */
export function clampView(o: View, W: number, H: number): View {
  return { ...o, x: clamp(o.x, -o.w / 2, W - o.w / 2), y: clamp(o.y, -o.h / 2, H - o.h / 2) };
}
