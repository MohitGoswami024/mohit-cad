import { describe, expect, it } from 'vitest';
import { extrudeProfile } from '../src/geometry/mesh';
import { PLANES } from '../src/geometry/planes';
import { detectProfiles } from '../src/geometry/profiles';
import type { Profile, SketchEntity, TriangleMesh } from '../src/types';

function signedVolume(mesh: TriangleMesh): number {
  let volume = 0;
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i];
    const ay = p[i + 1];
    const az = p[i + 2];
    const bx = p[i + 3];
    const by = p[i + 4];
    const bz = p[i + 5];
    const cx = p[i + 6];
    const cy = p[i + 7];
    const cz = p[i + 8];
    volume += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return volume / 6;
}

function bounds(mesh: TriangleMesh): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], mesh.positions[i + axis]);
      max[axis] = Math.max(max[axis], mesh.positions[i + axis]);
    }
  }
  return { min, max };
}

describe('extrude', () => {
  const rectangle: Profile = {
    kind: 'polygon',
    entityIds: ['box'],
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 20 },
      { x: 0, y: 20 },
    ],
  };

  it('builds a 10 by 20 by 30 box on the XY plane with outward faces', () => {
    const mesh = extrudeProfile(rectangle, PLANES.xy, 30);
    expect(signedVolume(mesh)).toBeCloseTo(6000);
    const box = bounds(mesh);
    expect(box.min).toEqual([0, 0, 0]);
    expect(box.max).toEqual([10, 20, 30]);
    expect(mesh.edges.length).toBeGreaterThan(0);
  });

  it('sends a negative depth the other way', () => {
    const mesh = extrudeProfile(rectangle, PLANES.xy, -30);
    expect(signedVolume(mesh)).toBeCloseTo(6000);
    const box = bounds(mesh);
    expect(box.min[2]).toBeCloseTo(-30);
    expect(box.max[2]).toBeCloseTo(0);
  });

  it('extrudes an XZ profile along -Y and a YZ profile along +X', () => {
    const front = bounds(extrudeProfile(rectangle, PLANES.xz, 10));
    expect(front.min).toEqual([0, -10, 0]);
    expect(front.max).toEqual([10, 0, 20]);
    const side = bounds(extrudeProfile(rectangle, PLANES.yz, 10));
    expect(side.min).toEqual([0, 0, 0]);
    expect(side.max).toEqual([10, 10, 20]);
  });

  it('extrudes a circle and a concave polyline', () => {
    const circle = extrudeProfile(
      { kind: 'circle', center: { x: 0, y: 0 }, radius: 10, entityIds: ['c'] },
      PLANES.xy,
      5,
    );
    const segments = 48;
    const polygonArea = 0.5 * segments * 100 * Math.sin((2 * Math.PI) / segments);
    expect(signedVolume(circle)).toBeCloseTo(polygonArea * 5, 0);

    const entities: SketchEntity[] = [
      {
        id: 'l',
        kind: 'polyline',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 30, y: 0 },
          { x: 30, y: 10 },
          { x: 10, y: 10 },
          { x: 10, y: 30 },
          { x: 0, y: 30 },
        ],
      },
    ];
    const profile = detectProfiles(entities)[0];
    const solid = extrudeProfile(profile, PLANES.xy, 2);
    expect(signedVolume(solid)).toBeCloseTo(1000);
  });

  it('returns nothing for a zero depth', () => {
    expect(extrudeProfile(rectangle, PLANES.xy, 0).positions.length).toBe(0);
  });
});
