import { describe, expect, it } from 'vitest';
import { detectProfiles, profileArea, rectangleCorners } from '../src/geometry/profiles';
import type { SketchEntity } from '../src/types';

function line(id: string, x1: number, y1: number, x2: number, y2: number): SketchEntity {
  return { id, kind: 'line', a: { x: x1, y: y1 }, b: { x: x2, y: y2 } };
}

describe('closed profiles', () => {
  it('treats a rectangle and a circle as closed', () => {
    const entities: SketchEntity[] = [
      { id: 'box', kind: 'rectangle', corner: { x: 0, y: 0 }, width: 40, height: 20 },
      { id: 'hole', kind: 'circle', center: { x: 5, y: 5 }, radius: 2 },
    ];
    const profiles = detectProfiles(entities);
    expect(profiles).toHaveLength(2);
    expect(profileArea(profiles[0])).toBeCloseTo(800);
    expect(profileArea(profiles[1])).toBeCloseTo(Math.PI * 4);
    expect(rectangleCorners({ corner: { x: 0, y: 0 }, width: 40, height: 20 })).toHaveLength(4);
  });

  it('joins four meeting lines into one loop', () => {
    const profiles = detectProfiles([
      line('a', 0, 0, 10, 0),
      line('b', 10, 0, 10, 10),
      line('c', 10, 10, 0, 10),
      line('d', 0, 10, 0, 0),
    ]);
    expect(profiles).toHaveLength(1);
    expect(profiles[0].kind).toBe('polygon');
    expect(profileArea(profiles[0])).toBeCloseTo(100);
    expect(profiles[0].entityIds.sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('does not close a loop that has a dangling branch', () => {
    const profiles = detectProfiles([
      line('a', 0, 0, 10, 0),
      line('b', 10, 0, 10, 10),
      line('c', 10, 10, 0, 10),
      line('d', 0, 10, 0, 0),
      line('spur', 0, 0, 0, -8),
    ]);
    expect(profiles).toHaveLength(0);
  });

  it('accepts a polyline only when it is closed', () => {
    const open = detectProfiles([
      { id: 'p', kind: 'polyline', closed: false, points: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }] },
    ]);
    const closed = detectProfiles([
      { id: 'p', kind: 'polyline', closed: true, points: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }] },
    ]);
    expect(open).toHaveLength(0);
    expect(closed).toHaveLength(1);
    expect(profileArea(closed[0])).toBeCloseTo(12.5);
  });

  it('joins endpoints that land within the tolerance', () => {
    const profiles = detectProfiles(
      [
        line('a', 0, 0, 10, 0),
        line('b', 10.1, 0, 10, 10),
        line('c', 10, 10, 0, 10),
        line('d', 0, 10, 0, 0.1),
      ],
      0.2,
    );
    expect(profiles).toHaveLength(1);
  });
});
