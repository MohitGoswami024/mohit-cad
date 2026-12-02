/**
 * Distance from a ray (a camera click) to a line segment (a sketch edge).
 * `direction` does not need to be unit length; it is normalised here.
 */

import { dot3, length3, sub3, type Vec3 } from './vec';

export function distanceFromRayToSegment(origin: Vec3, direction: Vec3, a: Vec3, b: Vec3): number {
  const dirLength = length3(direction);
  if (dirLength < 1e-12) return Number.POSITIVE_INFINITY;
  const d = { x: direction.x / dirLength, y: direction.y / dirLength, z: direction.z / dirLength };
  const ab = sub3(b, a);
  const ao = sub3(a, origin);
  const abLengthSquared = dot3(ab, ab);
  const directionDotEdge = dot3(d, ab);
  const denom = abLengthSquared - directionDotEdge * directionDotEdge;

  let segmentT = 0;
  let rayT = 0;

  if (abLengthSquared < 1e-12) {
    segmentT = 0;
    rayT = Math.max(0, dot3(ao, d));
  } else if (denom < 1e-10) {
    segmentT = 0;
    rayT = Math.max(0, dot3(ao, d));
  } else {
    segmentT = (dot3(ao, d) * directionDotEdge - dot3(ao, ab)) / denom;
    segmentT = Math.max(0, Math.min(1, segmentT));
    rayT = dot3(ao, d) + segmentT * directionDotEdge;
    if (rayT < 0) {
      rayT = 0;
      segmentT = dot3(sub3(origin, a), ab) / abLengthSquared;
      segmentT = Math.max(0, Math.min(1, segmentT));
    }
  }

  const onRay = {
    x: origin.x + rayT * d.x,
    y: origin.y + rayT * d.y,
    z: origin.z + rayT * d.z,
  };
  const onSegment = {
    x: a.x + segmentT * ab.x,
    y: a.y + segmentT * ab.y,
    z: a.z + segmentT * ab.z,
  };
  return Math.hypot(onRay.x - onSegment.x, onRay.y - onSegment.y, onRay.z - onSegment.z);
}
