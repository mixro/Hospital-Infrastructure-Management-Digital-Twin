import { describe, expect, it } from 'vitest';
import { clampView, fitView, openingView, zoomAt } from './zoomView';

const W = 1200;
const H = 600;

describe('diagram view', () => {
  it('shows the whole diagram on a large screen', () => {
    const v = openingView(W, H, 1300, 700);
    expect(v).toEqual(fitView(W, H, 1300, 700));
    expect(v.x).toBeLessThanOrEqual(0);
    expect(v.x + v.w).toBeGreaterThanOrEqual(W);
  });

  it('opens at a readable size on a phone, around the selected equipment', () => {
    const v = openingView(W, H, 366, 640, { x: 900, y: 300 });
    expect(366 / v.w).toBeCloseTo(1); // one diagram unit per pixel
    expect(v.x + v.w / 2).toBeCloseTo(900);
    expect(openingView(W, H, 366, 640, { x: 1190, y: 300 }).x + v.w).toBeCloseTo(W);
    expect(openingView(W, H, 366, 640).x).toBe(0);
  });

  it('fills the width of a phone held sideways', () => {
    const v = openingView(W, H, 820, 300);
    expect(v.w).toBeCloseTo(W);
    expect(v.h).toBeLessThan(H);
  });

  it('keeps the zoomed point in place and stops at the limits', () => {
    const o = { x: 0, y: 0, w: W, h: H };
    const at = { x: 300, y: 150 };
    const z = zoomAt(o, 0.5, at, W);
    expect((at.x - z.x) / z.w).toBeCloseTo((at.x - o.x) / o.w);
    expect(z.w / z.h).toBeCloseTo(W / H);
    expect(zoomAt(o, 0.001, at, W).w).toBeCloseTo(W * 0.2);
    expect(zoomAt(o, 100, at, W).w).toBeCloseTo(W * 1.2);
  });

  it('cannot be dragged off the screen', () => {
    const v = clampView({ x: 5000, y: -5000, w: 400, h: 300 }, W, H);
    expect(v.x + v.w / 2).toBe(W);
    expect(v.y + v.h / 2).toBe(0);
  });
});
