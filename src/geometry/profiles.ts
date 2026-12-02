/**
 * Finds closed profiles in a sketch.
 *
 * A profile is a loop with a real area. Rectangles and circles are
 * always closed. A polyline is closed when you click back on its
 * first point. Separate lines become one profile only when they form
 * a single clean loop: every corner touches exactly two lines.
 * A branch (three lines meeting) is left open on purpose, so the
 * result is easy to predict.
 */

import type { CircleEntity, Profile, RectangleEntity, SketchEntity } from '../types';
import { cleanLoop, distanceToSegment, ensureCCW, polygonArea } from './polygon';
import { dist2, type Vec2 } from './vec';

/** How far apart two endpoints can be and still count as the same corner. */
export const JOIN_TOLERANCE_MM = 0.2;

export function rectangleCorners(rectangle: Pick<RectangleEntity, 'corner' | 'width' | 'height'>): Vec2[] {
  const { corner, width, height } = rectangle;
  return [
    { x: corner.x, y: corner.y },
    { x: corner.x + width, y: corner.y },
    { x: corner.x + width, y: corner.y + height },
    { x: corner.x, y: corner.y + height },
  ];
}

export function sameEntityIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

export function profileArea(profile: Profile): number {
  if (profile.kind === 'circle') return Math.PI * profile.radius * profile.radius;
  return Math.abs(polygonArea(profile.points));
}

export function entitySnapPoints(entity: SketchEntity): Vec2[] {
  switch (entity.kind) {
    case 'line':
      return [entity.a, entity.b];
    case 'polyline':
      return entity.points.map((point) => ({ x: point.x, y: point.y }));
    case 'rectangle':
      return rectangleCorners(entity);
    case 'circle':
      return [
        entity.center,
        { x: entity.center.x + entity.radius, y: entity.center.y },
        { x: entity.center.x - entity.radius, y: entity.center.y },
        { x: entity.center.x, y: entity.center.y + entity.radius },
        { x: entity.center.x, y: entity.center.y - entity.radius },
      ];
    default:
      return [];
  }
}

type Segment = { a: Vec2; b: Vec2; entityId: string };

function segmentsOf(entity: SketchEntity): Segment[] {
  if (entity.kind === 'line') {
    return [{ a: entity.a, b: entity.b, entityId: entity.id }];
  }
  if (entity.kind === 'polyline' && !entity.closed) {
    const segments: Segment[] = [];
    for (let i = 0; i < entity.points.length - 1; i++) {
      segments.push({ a: entity.points[i], b: entity.points[i + 1], entityId: entity.id });
    }
    return segments;
  }
  return [];
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)].sort();
}

/**
 * Walk lines whose corners all have exactly two neighbours.
 * Anything with a dangling end or a branch is skipped.
 */
function loopsFromSegments(segments: Segment[], tolerance: number): Profile[] {
  type Node = { point: Vec2; edges: { to: number; entityId: string }[] };
  const nodes: Node[] = [];

  function nodeIndex(point: Vec2): number {
    for (let i = 0; i < nodes.length; i++) {
      if (dist2(nodes[i].point, point) <= tolerance) return i;
    }
    nodes.push({ point: { x: point.x, y: point.y }, edges: [] });
    return nodes.length - 1;
  }

  for (const segment of segments) {
    if (dist2(segment.a, segment.b) <= tolerance) continue;
    const start = nodeIndex(segment.a);
    const end = nodeIndex(segment.b);
    if (start === end) continue;
    nodes[start].edges.push({ to: end, entityId: segment.entityId });
    nodes[end].edges.push({ to: start, entityId: segment.entityId });
  }

  const seen = new Set<number>();
  const profiles: Profile[] = [];

  for (let start = 0; start < nodes.length; start++) {
    if (seen.has(start)) continue;
    const component: number[] = [];
    const queue = [start];
    seen.add(start);
    while (queue.length > 0) {
      const index = queue.pop() as number;
      component.push(index);
      for (const edge of nodes[index].edges) {
        if (!seen.has(edge.to)) {
          seen.add(edge.to);
          queue.push(edge.to);
        }
      }
    }

    const cleanLoopGraph =
      component.length >= 3 && component.every((index) => nodes[index].edges.length === 2);
    if (!cleanLoopGraph) continue;

    const points: Vec2[] = [];
    const ids: string[] = [];
    let previous = -1;
    let current = component[0];
    for (let step = 0; step < component.length; step++) {
      points.push(nodes[current].point);
      const next = nodes[current].edges.find((edge) => edge.to !== previous);
      if (!next) break;
      ids.push(next.entityId);
      previous = current;
      current = next.to;
    }
    if (points.length < 3) continue;
    const polygon = ensureCCW(cleanLoop(points, tolerance));
    if (polygon.length < 3 || Math.abs(polygonArea(polygon)) < 1e-6) continue;
    profiles.push({ kind: 'polygon', points: polygon, entityIds: uniqueIds(ids) });
  }

  return profiles;
}

function rectangleProfile(entity: RectangleEntity): Profile | null {
  if (Math.abs(entity.width) < 1e-6 || Math.abs(entity.height) < 1e-6) return null;
  const points = ensureCCW(rectangleCorners(entity));
  if (Math.abs(polygonArea(points)) < 1e-6) return null;
  return { kind: 'polygon', points, entityIds: [entity.id] };
}

function circleProfile(entity: CircleEntity): Profile | null {
  if (entity.radius <= 1e-6) return null;
  return {
    kind: 'circle',
    center: { x: entity.center.x, y: entity.center.y },
    radius: entity.radius,
    entityIds: [entity.id],
  };
}

export function detectProfiles(entities: SketchEntity[], tolerance = JOIN_TOLERANCE_MM): Profile[] {
  const profiles: Profile[] = [];
  const segments: Segment[] = [];

  for (const entity of entities) {
    if (entity.kind === 'rectangle') {
      const profile = rectangleProfile(entity);
      if (profile) profiles.push(profile);
      continue;
    }
    if (entity.kind === 'circle') {
      const profile = circleProfile(entity);
      if (profile) profiles.push(profile);
      continue;
    }
    if (entity.kind === 'polyline' && entity.closed) {
      const points = ensureCCW(cleanLoop(entity.points, tolerance));
      if (points.length >= 3 && Math.abs(polygonArea(points)) >= 1e-6) {
        profiles.push({ kind: 'polygon', points, entityIds: [entity.id] });
      }
      continue;
    }
    segments.push(...segmentsOf(entity));
  }

  profiles.push(...loopsFromSegments(segments, tolerance));
  return profiles;
}

/** How close a sketch point is to an entity's outline, in millimetres on the plane. */
export function distanceToEntity(point: Vec2, entity: SketchEntity): number {
  switch (entity.kind) {
    case 'line':
      return distanceToSegment(point, entity.a, entity.b);
    case 'polyline': {
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < entity.points.length - 1; i++) {
        best = Math.min(best, distanceToSegment(point, entity.points[i], entity.points[i + 1]));
      }
      if (entity.closed && entity.points.length > 2) {
        const last = entity.points[entity.points.length - 1];
        best = Math.min(best, distanceToSegment(point, last, entity.points[0]));
      }
      return best;
    }
    case 'rectangle': {
      const corners = rectangleCorners(entity);
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < corners.length; i++) {
        best = Math.min(best, distanceToSegment(point, corners[i], corners[(i + 1) % corners.length]));
      }
      return best;
    }
    case 'circle':
      return Math.abs(dist2(point, entity.center) - entity.radius);
    default:
      return Number.POSITIVE_INFINITY;
  }
}
