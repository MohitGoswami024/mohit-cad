/**
 * Small 2D and 3D vector helpers.
 *
 * A vector here is just an object of numbers, in millimetres.
 * { x: 10, y: 0 } means "10 mm along X". We keep these as plain
 * objects so they can be saved to JSON and stored in undo history.
 */

export type Vec2 = { x: number; y: number };
export type Vec3 = { x: number; y: number; z: number };

export function vec2(x: number, y: number): Vec2 {
  return { x, y };
}

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function add2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function dist2(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function length2(a: Vec2): number {
  return Math.hypot(a.x, a.y);
}

export function length3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

/** Returns a unit vector, or the zero vector if `a` has no length. */
export function normalize3(a: Vec3): Vec3 {
  const len = length3(a);
  if (len < 1e-12) return { x: 0, y: 0, z: 0 };
  return scale3(a, 1 / len);
}

export function copy2(a: Vec2): Vec2 {
  return { x: a.x, y: a.y };
}

export function copy3(a: Vec3): Vec3 {
  return { x: a.x, y: a.y, z: a.z };
}
