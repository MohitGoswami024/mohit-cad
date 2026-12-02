/**
 * Sketch edges as 3D segments, so a click in the viewer can find
 * the line, rectangle, or circle the user meant.
 */

import { tessellateCircle } from '../geometry/mesh';
import { PLANES, toWorld } from '../geometry/planes';
import { rectangleCorners } from '../geometry/profiles';
import type { CadDocument, Vec2, Vec3 } from '../types';

export type SketchSegment = {
  sketchId: string;
  entityId: string;
  a: Vec3;
  b: Vec3;
};

export function sketchSegments(doc: CadDocument): SketchSegment[] {
  const segments: SketchSegment[] = [];
  for (const sketch of doc.sketches) {
    const plane = PLANES[sketch.plane];
    const add = (entityId: string, a: Vec2, b: Vec2) => {
      segments.push({
        sketchId: sketch.id,
        entityId,
        a: toWorld(plane, a),
        b: toWorld(plane, b),
      });
    };
    for (const entity of sketch.entities) {
      if (entity.kind === 'line') add(entity.id, entity.a, entity.b);
      if (entity.kind === 'polyline') {
        for (let i = 0; i < entity.points.length - 1; i++) add(entity.id, entity.points[i], entity.points[i + 1]);
        if (entity.closed && entity.points.length > 2) {
          add(entity.id, entity.points[entity.points.length - 1], entity.points[0]);
        }
      }
      if (entity.kind === 'rectangle') {
        const corners = rectangleCorners(entity);
        for (let i = 0; i < corners.length; i++) add(entity.id, corners[i], corners[(i + 1) % corners.length]);
      }
      if (entity.kind === 'circle') {
        const points = tessellateCircle(entity.center, entity.radius, 24);
        for (let i = 0; i < points.length; i++) add(entity.id, points[i], points[(i + 1) % points.length]);
      }
    }
  }
  return segments;
}
