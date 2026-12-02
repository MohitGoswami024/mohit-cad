/**
 * Builds a solid by pushing a closed profile along its plane normal.
 *
 * The result is a triangle mesh: a list of corners and which way each
 * triangle faces. Version 1 does this itself. A later version can ask
 * a real CAD kernel (OpenCascade, Manifold, …) for the same mesh and
 * the viewer would not need to change.
 */

import type { Plane } from './planes';
import { toWorld } from './planes';
import { cleanLoop, ensureCCW, triangulatePolygon } from './polygon';
import { type TriangleMesh, type Profile } from '../types';
import { cross3, length3, scale3, sub3, type Vec2, type Vec3 } from './vec';

const CIRCLE_SEGMENTS = 48;

export function tessellateCircle(center: Vec2, radius: number, segments = CIRCLE_SEGMENTS): Vec2[] {
  const points: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = (Math.PI * 2 * i) / segments;
    points.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    });
  }
  return points;
}

function pushTriangle(
  positions: number[],
  normals: number[],
  a: Vec3,
  b: Vec3,
  c: Vec3,
  outward: Vec3,
): void {
  const normal = cross3(sub3(b, a), sub3(c, a));
  if (length3(normal) < 1e-10) return;
  let p = a;
  let q = b;
  let r = c;
  let facing = normal;
  if (facing.x * outward.x + facing.y * outward.y + facing.z * outward.z < 0) {
    q = c;
    r = b;
    facing = scale3(normal, -1);
  }
  const len = length3(facing);
  const nx = facing.x / len;
  const ny = facing.y / len;
  const nz = facing.z / len;
  positions.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
  normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

function pushEdge(edges: number[], a: Vec3, b: Vec3): void {
  edges.push(a.x, a.y, a.z, b.x, b.y, b.z);
}

function emptyMesh(): TriangleMesh {
  return {
    positions: new Float32Array(),
    normals: new Float32Array(),
    edges: new Float32Array(),
  };
}

/**
 * Extrude `profile` by `depth` millimetres along `plane.normal`.
 * A negative depth goes the other way. Zero depth returns an empty mesh.
 */
export function extrudeProfile(profile: Profile, plane: Plane, depth: number): TriangleMesh {
  if (!Number.isFinite(depth) || Math.abs(depth) < 1e-6) return emptyMesh();

  const loop =
    profile.kind === 'circle'
      ? tessellateCircle(profile.center, profile.radius)
      : ensureCCW(cleanLoop(profile.points));
  if (loop.length < 3) return emptyMesh();

  const positions: number[] = [];
  const normals: number[] = [];
  const edges: number[] = [];
  const place = (point: Vec2, distance: number): Vec3 => toWorld(plane, point, distance);

  const sign = depth >= 0 ? 1 : -1;
  const outwardBottom = scale3(plane.normal, -sign);
  const outwardTop = scale3(plane.normal, sign);
  const capTriangles = triangulatePolygon(loop);

  for (let i = 0; i < capTriangles.length; i += 3) {
    const p0 = loop[capTriangles[i]];
    const p1 = loop[capTriangles[i + 1]];
    const p2 = loop[capTriangles[i + 2]];
    pushTriangle(positions, normals, place(p0, 0), place(p1, 0), place(p2, 0), outwardBottom);
    pushTriangle(positions, normals, place(p0, depth), place(p1, depth), place(p2, depth), outwardTop);
  }

  const verticalStride = profile.kind === 'circle' ? 6 : 1;
  for (let i = 0; i < loop.length; i++) {
    const current = loop[i];
    const next = loop[(i + 1) % loop.length];
    const edge = { x: next.x - current.x, y: next.y - current.y };
    // Interior of a CCW loop is on the left of each edge, so the
    // outward direction is the right-hand perpendicular (dy, -dx).
    const outward = {
      x: edge.y * plane.u.x + -edge.x * plane.v.x,
      y: edge.y * plane.u.y + -edge.x * plane.v.y,
      z: edge.y * plane.u.z + -edge.x * plane.v.z,
    };
    const a = place(current, 0);
    const b = place(next, 0);
    const c = place(next, depth);
    const d = place(current, depth);
    pushTriangle(positions, normals, a, b, c, outward);
    pushTriangle(positions, normals, a, c, d, outward);
    pushEdge(edges, a, b);
    pushEdge(edges, place(current, depth), place(next, depth));
    if (i % verticalStride === 0) pushEdge(edges, a, d);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    edges: new Float32Array(edges),
  };
}
