/**
 * Changes to the CAD document. Every function mutates the document
 * it is given. The app clones the document first and keeps the old
 * copy for undo, so these functions do not know about the history stack.
 */

import type {
  CadDocument,
  EntityDraft,
  Extrusion,
  PlaneId,
  Sketch,
  SketchEntity,
} from './types';
import { length2, sub2 } from './geometry/vec';

export function createEmptyDocument(): CadDocument {
  return { version: 1, nextId: 1, sketches: [], extrusions: [] };
}

function takeId(doc: CadDocument, prefix: string): string {
  const id = `${prefix}-${doc.nextId}`;
  doc.nextId += 1;
  return id;
}

function cleanName(name: string, fallback: string): string {
  const trimmed = name.trim().slice(0, 80);
  return trimmed.length > 0 ? trimmed : fallback;
}

/** "Sketch 1", then "Sketch 2", skipping any name that is already used. */
function nextFeatureName(existing: string[], prefix: string): string {
  const used = new Set(existing);
  let number = 1;
  while (used.has(`${prefix} ${number}`)) number += 1;
  return `${prefix} ${number}`;
}

export function findSketch(doc: CadDocument, id: string): Sketch | undefined {
  return doc.sketches.find((sketch) => sketch.id === id);
}

export function findExtrusion(doc: CadDocument, id: string): Extrusion | undefined {
  return doc.extrusions.find((extrusion) => extrusion.id === id);
}

export function createSketch(doc: CadDocument, plane: PlaneId): Sketch {
  const id = takeId(doc, 'sketch');
  const sketch: Sketch = {
    id,
    name: nextFeatureName(doc.sketches.map((item) => item.name), 'Sketch'),
    plane,
    entities: [],
  };
  doc.sketches.push(sketch);
  return sketch;
}

export function renameSketch(doc: CadDocument, id: string, name: string): void {
  const sketch = findSketch(doc, id);
  if (!sketch) return;
  sketch.name = cleanName(name, sketch.name);
}

export function removeSketch(doc: CadDocument, id: string): void {
  doc.sketches = doc.sketches.filter((sketch) => sketch.id !== id);
  doc.extrusions = doc.extrusions.filter((extrusion) => extrusion.sketchId !== id);
}

function copyDraft(draft: EntityDraft, id: string): SketchEntity {
  switch (draft.kind) {
    case 'line':
      return { id, kind: 'line', a: { ...draft.a }, b: { ...draft.b } };
    case 'polyline':
      return {
        id,
        kind: 'polyline',
        closed: draft.closed,
        points: draft.points.map((point) => ({ ...point })),
      };
    case 'rectangle':
      return {
        id,
        kind: 'rectangle',
        corner: { ...draft.corner },
        width: draft.width,
        height: draft.height,
      };
    case 'circle':
      return { id, kind: 'circle', center: { ...draft.center }, radius: draft.radius };
  }
}

export function addEntity(doc: CadDocument, sketchId: string, draft: EntityDraft): SketchEntity | null {
  const sketch = findSketch(doc, sketchId);
  if (!sketch) return null;
  const entity = copyDraft(draft, takeId(doc, 'entity'));
  sketch.entities.push(entity);
  return entity;
}

export function removeEntity(doc: CadDocument, sketchId: string, entityId: string): void {
  const sketch = findSketch(doc, sketchId);
  if (!sketch) return;
  sketch.entities = sketch.entities.filter((entity) => entity.id !== entityId);
}

export function setRectangleSize(
  doc: CadDocument,
  sketchId: string,
  entityId: string,
  width: number,
  height: number,
): boolean {
  const sketch = findSketch(doc, sketchId);
  const entity = sketch?.entities.find((item) => item.id === entityId);
  if (!entity || entity.kind !== 'rectangle') return false;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
  if (Math.abs(width) < 1e-6 || Math.abs(height) < 1e-6) return false;
  entity.width = width;
  entity.height = height;
  return true;
}

export function setCircleRadius(doc: CadDocument, sketchId: string, entityId: string, radius: number): boolean {
  const sketch = findSketch(doc, sketchId);
  const entity = sketch?.entities.find((item) => item.id === entityId);
  if (!entity || entity.kind !== 'circle') return false;
  if (!Number.isFinite(radius) || radius <= 0) return false;
  entity.radius = radius;
  return true;
}

/** Keeps the line's start point and direction, and changes its length. */
export function setLineLength(doc: CadDocument, sketchId: string, entityId: string, length: number): boolean {
  const sketch = findSketch(doc, sketchId);
  const entity = sketch?.entities.find((item) => item.id === entityId);
  if (!entity || entity.kind !== 'line') return false;
  if (!Number.isFinite(length) || length <= 0) return false;
  const delta = sub2(entity.b, entity.a);
  const current = length2(delta);
  if (current < 1e-9) {
    entity.b = { x: entity.a.x + length, y: entity.a.y };
    return true;
  }
  const scale = length / current;
  entity.b = { x: entity.a.x + delta.x * scale, y: entity.a.y + delta.y * scale };
  return true;
}

export function createExtrusion(
  doc: CadDocument,
  sketchId: string,
  entityIds: string[],
  depth: number,
): Extrusion | null {
  if (!findSketch(doc, sketchId)) return null;
  if (!Number.isFinite(depth) || depth === 0) return null;
  const id = takeId(doc, 'extrude');
  const extrusion: Extrusion = {
    id,
    name: nextFeatureName(doc.extrusions.map((item) => item.name), 'Extrusion'),
    sketchId,
    entityIds: [...entityIds].sort(),
    depth,
  };
  doc.extrusions.push(extrusion);
  return extrusion;
}

export function renameExtrusion(doc: CadDocument, id: string, name: string): void {
  const extrusion = findExtrusion(doc, id);
  if (!extrusion) return;
  extrusion.name = cleanName(name, extrusion.name);
}

export function setExtrusionDepth(doc: CadDocument, id: string, depth: number): boolean {
  const extrusion = findExtrusion(doc, id);
  if (!extrusion) return false;
  if (!Number.isFinite(depth) || depth === 0) return false;
  extrusion.depth = depth;
  return true;
}

export function removeExtrusion(doc: CadDocument, id: string): void {
  doc.extrusions = doc.extrusions.filter((extrusion) => extrusion.id !== id);
}
