import { describe, expect, it } from 'vitest';
import { PLANES, toSketch, toWorld } from '../src/geometry/planes';
import { polygonArea, triangulatePolygon } from '../src/geometry/polygon';
import { distanceFromRayToSegment } from '../src/geometry/ray';
import { snapPoint, snapValue } from '../src/geometry/snap';
import type { Vec2 } from '../src/geometry/vec';

describe('grid snap', () => {
  it('rounds to the nearest step, including negative numbers', () => {
    expect(snapValue(12, 5)).toBe(10);
    expect(snapValue(13, 5)).toBe(15);
    expect(snapValue(-1, 5)).toBe(0);
    expect(snapValue(-4, 5)).toBe(-5);
    expect(snapValue(7, 0)).toBe(7);
  });

  it('snaps both axes', () => {
    expect(snapPoint({ x: 12.4, y: -8 }, 5)).toEqual({ x: 10, y: -10 });
  });
});

describe('sketch planes', () => {
  it('round-trips a sketch point on every plane', () => {
    const point = { x: 12, y: -7 };
    for (const plane of Object.values(PLANES)) {
      const world = toWorld(plane, point, 4);
      expect(toSketch(plane, world)).toEqual(point);
      const back = toWorld(plane, point, 0);
      expect(world.x - back.x).toBeCloseTo(plane.normal.x * 4);
      expect(world.y - back.y).toBeCloseTo(plane.normal.y * 4);
      expect(world.z - back.z).toBeCloseTo(plane.normal.z * 4);
    }
  });

  it('puts an XZ sketch point on the front plane and a positive offset toward -Y', () => {
    const world = toWorld(PLANES.xz, { x: 10, y: 20 }, 5);
    expect(world).toEqual({ x: 10, y: -5, z: 20 });
  });
});

describe('polygons', () => {
  it('reports a counter-clockwise rectangle as positive area', () => {
    const square: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 0, y: 4 },
    ];
    expect(polygonArea(square)).toBeCloseTo(40);
  });

  it('triangulates a concave L without losing area', () => {
    const shape: Vec2[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 30 },
      { x: 0, y: 30 },
    ];
    const triangles = triangulatePolygon(shape);
    expect(triangles.length).toBe(12);
    let area = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      area += polygonArea([shape[triangles[i]], shape[triangles[i + 1]], shape[triangles[i + 2]]]);
    }
    expect(area).toBeCloseTo(polygonArea(shape));
    expect(area).toBeCloseTo(500);
  });
});

describe('ray distance', () => {
  it('is zero when the ray hits a segment', () => {
    const distance = distanceFromRayToSegment(
      { x: 0, y: 0, z: 10 },
      { x: 0, y: 0, z: -1 },
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    );
    expect(distance).toBeCloseTo(0);
  });

  it('measures a miss beside the segment', () => {
    const distance = distanceFromRayToSegment(
      { x: 0, y: 5, z: 10 },
      { x: 0, y: 0, z: -2 },
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    );
    expect(distance).toBeCloseTo(5);
  });
});
