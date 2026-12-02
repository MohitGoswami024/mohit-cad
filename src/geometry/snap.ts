/**
 * Grid snapping. A step of 5 means the cursor jumps to 0, 5, 10, 15…
 * Typed dimensions do not get snapped — if you type 12.5, you get 12.5.
 */

import type { Vec2 } from './vec';

export function snapValue(value: number, step: number): number {
  if (!Number.isFinite(value)) return value;
  if (!Number.isFinite(step) || step <= 0) return value;
  const snapped = Math.round(value / step) * step;
  // Math.round can produce -0, which is annoying in the status bar.
  return snapped === 0 ? 0 : snapped;
}

export function snapPoint(point: Vec2, step: number): Vec2 {
  return {
    x: snapValue(point.x, step),
    y: snapValue(point.y, step),
  };
}
