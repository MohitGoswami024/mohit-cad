/**
 * Turns one extrusion feature into a mesh the viewer can draw
 * and the STL exporter can write. Returns null when the sketch
 * no longer has the closed profile the extrusion was built from
 * (for example the rectangle was deleted).
 */

import { detectProfiles, sameEntityIds } from './geometry/profiles';
import { PLANES } from './geometry/planes';
import { meshKernel } from './kernel/kernel';
import type { CadDocument, Extrusion, Profile, TriangleMesh } from './types';

export function profileForExtrusion(doc: CadDocument, extrusion: Extrusion): Profile | null {
  const sketch = doc.sketches.find((item) => item.id === extrusion.sketchId);
  if (!sketch) return null;
  return detectProfiles(sketch.entities).find((profile) => sameEntityIds(profile.entityIds, extrusion.entityIds)) ?? null;
}

export function solidMeshFor(doc: CadDocument, extrusion: Extrusion): TriangleMesh | null {
  const sketch = doc.sketches.find((item) => item.id === extrusion.sketchId);
  if (!sketch) return null;
  const profile = profileForExtrusion(doc, extrusion);
  if (!profile) return null;
  const mesh = meshKernel.extrude(profile, PLANES[sketch.plane], extrusion.depth);
  if (mesh.positions.length === 0) return null;
  return mesh;
}
