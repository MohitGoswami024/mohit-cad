/**
 * The nouns of the app. Everything the user creates is one of these,
 * stored in millimetres. Three.js never appears in this file — the
 * viewer turns these numbers into pictures later.
 */

import type { PlaneId } from './geometry/planes';
import type { Vec2, Vec3 } from './geometry/vec';

export type { PlaneId, Vec2, Vec3 };

/** A straight segment between two points on a sketch. */
export type LineEntity = {
  id: string;
  kind: 'line';
  a: Vec2;
  b: Vec2;
};

/**
 * A chain of points. `closed` means the last point is joined back
 * to the first, which makes a profile you can extrude.
 */
export type PolylineEntity = {
  id: string;
  kind: 'polyline';
  points: Vec2[];
  closed: boolean;
};

/** `corner` is one corner. Width runs along the plane's u axis, height along v. */
export type RectangleEntity = {
  id: string;
  kind: 'rectangle';
  corner: Vec2;
  width: number;
  height: number;
};

export type CircleEntity = {
  id: string;
  kind: 'circle';
  center: Vec2;
  radius: number;
};

export type SketchEntity = LineEntity | PolylineEntity | RectangleEntity | CircleEntity;

/** A sketch before it has been given an id and stored. */
export type EntityDraft =
  | Omit<LineEntity, 'id'>
  | Omit<PolylineEntity, 'id'>
  | Omit<RectangleEntity, 'id'>
  | Omit<CircleEntity, 'id'>;

export type Sketch = {
  id: string;
  name: string;
  plane: PlaneId;
  entities: SketchEntity[];
};

/**
 * One solid. It remembers which sketch shapes it was built from
 * (`entityIds`) and how far it was pushed (`depth`, millimetres).
 * Positive depth follows the plane normal.
 */
export type Extrusion = {
  id: string;
  name: string;
  sketchId: string;
  entityIds: string[];
  depth: number;
};

export type CadDocument = {
  version: 1;
  /** The next number to use when creating sketch-N, entity-N, or extrude-N. */
  nextId: number;
  sketches: Sketch[];
  extrusions: Extrusion[];
};

/** A closed shape the extrude tool can turn into a solid. */
export type Profile =
  | { kind: 'polygon'; points: Vec2[]; entityIds: string[] }
  | { kind: 'circle'; center: Vec2; radius: number; entityIds: string[] };

/** What the user has clicked in the tree or in the 3D view. */
export type Selection =
  | { kind: 'none' }
  | { kind: 'sketch'; id: string }
  | { kind: 'entity'; sketchId: string; entityId: string }
  | { kind: 'profile'; sketchId: string; entityIds: string[] }
  | { kind: 'extrusion'; id: string };

export type DrawTool = 'select' | 'line' | 'polyline' | 'rectangle' | 'circle' | 'measure';

/** A shape drawn on top of the sketch before it is saved. */
export type PreviewShape =
  | { kind: 'line'; a: Vec2; b: Vec2 }
  | { kind: 'polyline'; points: Vec2[]; closed: boolean }
  | { kind: 'rectangle'; corner: Vec2; width: number; height: number }
  | { kind: 'circle'; center: Vec2; radius: number };

/** Triangle soup in world millimetres. `edges` is pairs of points for the outline. */
export type TriangleMesh = {
  positions: Float32Array;
  normals: Float32Array;
  edges: Float32Array;
};
