/**
 * Points the measure tool prefers to land on: sketch corners, circle
 * quadrants, and the matching corners at the top of each extrusion.
 */

import { detectProfiles, entitySnapPoints, sameEntityIds } from './geometry/profiles';
import { PLANES, toWorld } from './geometry/planes';
import type { CadDocument, SketchEntity, Vec3 } from './types';

function profilePoints(entityIds: string[], entities: SketchEntity[]): { x: number; y: number }[] {
  const profile = detectProfiles(entities).find((item) => sameEntityIds(item.entityIds, entityIds));
  if (!profile) return [];
  if (profile.kind === 'circle') {
    const { center, radius } = profile;
    return [
      center,
      { x: center.x + radius, y: center.y },
      { x: center.x - radius, y: center.y },
      { x: center.x, y: center.y + radius },
      { x: center.x, y: center.y - radius },
    ];
  }
  return profile.points;
}

export function measureSnapPoints(doc: CadDocument): Vec3[] {
  const points: Vec3[] = [];
  for (const sketch of doc.sketches) {
    const plane = PLANES[sketch.plane];
    for (const entity of sketch.entities) {
      for (const point of entitySnapPoints(entity)) {
        points.push(toWorld(plane, point, 0));
      }
    }
  }
  for (const extrusion of doc.extrusions) {
    const sketch = doc.sketches.find((item) => item.id === extrusion.sketchId);
    if (!sketch) continue;
    const plane = PLANES[sketch.plane];
    for (const point of profilePoints(extrusion.entityIds, sketch.entities)) {
      points.push(toWorld(plane, point, 0));
      points.push(toWorld(plane, point, extrusion.depth));
    }
  }
  return points;
}
