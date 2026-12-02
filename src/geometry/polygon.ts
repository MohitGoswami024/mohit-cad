/**
 * Polygon math used by closed-profile detection and by the extrude caps.
 *
 * "CCW" means counter-clockwise. We store every solid profile that way
 * so the outside faces of an extrusion can be built consistently.
 */

import { dist2, type Vec2 } from './vec';

/** Signed area. Positive means the points go counter-clockwise. */
export function polygonArea(points: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function ensureCCW(points: Vec2[]): Vec2[] {
  const copy = points.map((p) => ({ x: p.x, y: p.y }));
  if (polygonArea(copy) < 0) copy.reverse();
  return copy;
}

/** Drop repeated neighbours, and a closing point that duplicates the start. */
export function cleanLoop(points: Vec2[], tolerance = 1e-6): Vec2[] {
  const cleaned: Vec2[] = [];
  for (const point of points) {
    const previous = cleaned[cleaned.length - 1];
    if (!previous || dist2(previous, point) > tolerance) cleaned.push({ x: point.x, y: point.y });
  }
  if (cleaned.length > 1 && dist2(cleaned[0], cleaned[cleaned.length - 1]) <= tolerance) {
    cleaned.pop();
  }
  return cleaned;
}

export function pointInPolygon(point: Vec2, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = a.y > point.y !== b.y > point.y;
    if (!crosses) continue;
    const xAtY = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (point.x < xAtY) inside = !inside;
  }
  return inside;
}

export function distanceToSegment(point: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 1e-12) return dist2(point, a);
  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function turn(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function strictlyInsideTriangle(point: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const ab = turn(a, b, point);
  const bc = turn(b, c, point);
  const ca = turn(c, a, point);
  const hasNegative = ab < -1e-8 || bc < -1e-8 || ca < -1e-8;
  const hasPositive = ab > 1e-8 || bc > 1e-8 || ca > 1e-8;
  const onEdge = Math.abs(ab) <= 1e-8 || Math.abs(bc) <= 1e-8 || Math.abs(ca) <= 1e-8;
  return !hasNegative && !hasPositive ? false : !(hasNegative && hasPositive) && !onEdge;
}

/**
 * Split a simple polygon into triangles. Returns index triples into `points`.
 * The polygon must be counter-clockwise and must not cross itself.
 * A convex shape that the ear clipper cannot finish falls back to a fan.
 */
export function triangulatePolygon(points: Vec2[]): number[] {
  const count = points.length;
  if (count < 3) return [];
  if (count === 3) return [0, 1, 2];

  const remaining: number[] = [];
  for (let i = 0; i < count; i++) remaining.push(i);
  const triangles: number[] = [];
  let guard = 0;

  while (remaining.length > 3 && guard++ < count * count) {
    let clipped = false;
    for (let i = 0; i < remaining.length; i++) {
      const i0 = remaining[(i + remaining.length - 1) % remaining.length];
      const i1 = remaining[i];
      const i2 = remaining[(i + 1) % remaining.length];
      if (turn(points[i0], points[i1], points[i2]) <= 1e-8) continue;
      let blocked = false;
      for (const index of remaining) {
        if (index === i0 || index === i1 || index === i2) continue;
        if (strictlyInsideTriangle(points[index], points[i0], points[i1], points[i2])) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      triangles.push(i0, i1, i2);
      remaining.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }

  if (remaining.length === 3) triangles.push(remaining[0], remaining[1], remaining[2]);
  if (triangles.length < (count - 2) * 3) {
    const fan: number[] = [];
    for (let i = 1; i < count - 1; i++) fan.push(0, i, i + 1);
    return fan;
  }
  return triangles;
}
