/**
 * Sketch planes.
 *
 * Fieldline uses a Z-up coordinate system, which is common in engineering
 * class: X to the right, Y toward the back of the screen, Z up.
 * Units are millimetres.
 *
 * A sketch is flat, so it only has two axes while you draw:
 *   u = "right" on the page
 *   v = "up" on the page
 * The normal sticks straight out of the page, toward the camera.
 *
 *   XY  ground plane.   u = +X, v = +Y, normal = +Z (up)
 *   YZ  right-side wall. u = +Y, v = +Z, normal = +X
 *   XZ  front wall.     u = +X, v = +Z, normal = −Y
 *
 * u, v, and the normal are always perpendicular and unit length,
 * and u × v = normal (a right-handed set of axes).
 */

import { dot3, type Vec2, type Vec3 } from './vec';

export type PlaneId = 'xy' | 'yz' | 'xz';

export type Plane = {
  id: PlaneId;
  /** Short name shown in the feature tree, like "XY". */
  label: string;
  /** One sentence that explains the plane to a new user. */
  description: string;
  origin: Vec3;
  u: Vec3;
  v: Vec3;
  normal: Vec3;
};

export const PLANES: Record<PlaneId, Plane> = {
  xy: {
    id: 'xy',
    label: 'XY',
    description: 'Top plane. The normal points up, along Z.',
    origin: { x: 0, y: 0, z: 0 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 1, z: 0 },
    normal: { x: 0, y: 0, z: 1 },
  },
  yz: {
    id: 'yz',
    label: 'YZ',
    description: 'Right plane. The normal points along X.',
    origin: { x: 0, y: 0, z: 0 },
    u: { x: 0, y: 1, z: 0 },
    v: { x: 0, y: 0, z: 1 },
    normal: { x: 1, y: 0, z: 0 },
  },
  xz: {
    id: 'xz',
    label: 'XZ',
    description: 'Front plane. The normal points along −Y.',
    origin: { x: 0, y: 0, z: 0 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 0, z: 1 },
    normal: { x: 0, y: -1, z: 0 },
  },
};

export const PLANE_IDS: PlaneId[] = ['xy', 'yz', 'xz'];

/** Turn a sketch point (u, v) into a 3D point. `distance` moves along the normal. */
export function toWorld(plane: Plane, point: Vec2, distance = 0): Vec3 {
  return {
    x: plane.origin.x + point.x * plane.u.x + point.y * plane.v.x + distance * plane.normal.x,
    y: plane.origin.y + point.x * plane.u.y + point.y * plane.v.y + distance * plane.normal.y,
    z: plane.origin.z + point.x * plane.u.z + point.y * plane.v.z + distance * plane.normal.z,
  };
}

/** The reverse of toWorld: drop a 3D point onto the plane's millimetre page. */
export function toSketch(plane: Plane, point: Vec3): Vec2 {
  const dx = point.x - plane.origin.x;
  const dy = point.y - plane.origin.y;
  const dz = point.z - plane.origin.z;
  const offset = { x: dx, y: dy, z: dz };
  return {
    x: dot3(offset, plane.u),
    y: dot3(offset, plane.v),
  };
}
