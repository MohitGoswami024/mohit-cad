/**
 * Save / open a project as JSON. The file is the document itself:
 * sketches, extrusions, and the next id. Meshes are not stored,
 * because they can be rebuilt from the sketches.
 */

import { createEmptyDocument } from '../document';
import type { CadDocument, PlaneId, SketchEntity } from '../types';
import type { Vec2 } from '../geometry/vec';

export const PROJECT_APP = 'fieldline';
export const PROJECT_VERSION = 1;

export function serializeProject(doc: CadDocument): string {
  return JSON.stringify({ app: PROJECT_APP, version: PROJECT_VERSION, document: doc }, null, 2);
}

export function parseProject(text: string): CadDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!isRecord(parsed)) throw new Error('That file is not a Fieldline project.');
  if (parsed.app !== PROJECT_APP || parsed.version !== PROJECT_VERSION) {
    throw new Error('This file is not a Fieldline v1 project.');
  }
  if (!isRecord(parsed.document)) throw new Error('This project file has no document.');
  const doc = readDocument(parsed.document);
  bumpNextId(doc);
  return doc;
}

function readDocument(value: Record<string, unknown>): CadDocument {
  if (value.version !== 1) throw new Error('This project uses a version Fieldline cannot open.');
  if (!Array.isArray(value.sketches) || !Array.isArray(value.extrusions)) {
    throw new Error('This project file is missing its sketches.');
  }
  if (value.sketches.length > 500 || value.extrusions.length > 500) {
    throw new Error('This project is too big for version 1.');
  }
  const doc = createEmptyDocument();
  doc.nextId = readPositiveInt(value.nextId, 'next id');
  let entityCount = 0;
  for (const sketchValue of value.sketches) {
    if (!isRecord(sketchValue)) throw new Error('A sketch in this file is unreadable.');
    const plane = sketchValue.plane;
    if (plane !== 'xy' && plane !== 'yz' && plane !== 'xz') {
      throw new Error('A sketch uses a plane Fieldline does not know.');
    }
    if (!Array.isArray(sketchValue.entities)) throw new Error('A sketch is missing its shapes.');
    const entities: SketchEntity[] = [];
    for (const entityValue of sketchValue.entities) {
      entities.push(readEntity(entityValue));
      entityCount += 1;
      if (entityCount > 5000) throw new Error('This project is too big for version 1.');
    }
    doc.sketches.push({
      id: readId(sketchValue.id),
      name: readName(sketchValue.name, 'Sketch'),
      plane: plane as PlaneId,
      entities,
    });
  }
  for (const extrusionValue of value.extrusions) {
    if (!isRecord(extrusionValue)) throw new Error('A solid in this file is unreadable.');
    if (!Array.isArray(extrusionValue.entityIds) || !extrusionValue.entityIds.every((id) => typeof id === 'string')) {
      throw new Error('A solid does not say which sketch shapes it uses.');
    }
    const depth = extrusionValue.depth;
    if (typeof depth !== 'number' || !Number.isFinite(depth)) {
      throw new Error('A solid has a depth that is not a number.');
    }
    doc.extrusions.push({
      id: readId(extrusionValue.id),
      name: readName(extrusionValue.name, 'Extrusion'),
      sketchId: readId(extrusionValue.sketchId),
      entityIds: extrusionValue.entityIds.map((id) => String(id)),
      depth,
    });
  }
  return doc;
}

function readEntity(value: unknown): SketchEntity {
  if (!isRecord(value)) throw new Error('A sketch shape in this file is unreadable.');
  const id = readId(value.id);
  if (value.kind === 'line') {
    return { id, kind: 'line', a: readVec2(value.a), b: readVec2(value.b) };
  }
  if (value.kind === 'polyline') {
    if (!Array.isArray(value.points) || typeof value.closed !== 'boolean') {
      throw new Error('A polyline in this file is unreadable.');
    }
    const points = value.points.map(readVec2);
    if (points.length < 2 || (value.closed && points.length < 3)) {
      throw new Error('A polyline in this file does not have enough points.');
    }
    return { id, kind: 'polyline', points, closed: value.closed };
  }
  if (value.kind === 'rectangle') {
    const width = value.width;
    const height = value.height;
    if (typeof width !== 'number' || typeof height !== 'number' || !Number.isFinite(width) || !Number.isFinite(height)) {
      throw new Error('A rectangle in this file has a bad size.');
    }
    return { id, kind: 'rectangle', corner: readVec2(value.corner), width, height };
  }
  if (value.kind === 'circle') {
    const radius = value.radius;
    if (typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
      throw new Error('A circle in this file has a bad radius.');
    }
    return { id, kind: 'circle', center: readVec2(value.center), radius };
  }
  throw new Error('This file contains a shape Fieldline does not know.');
}

function bumpNextId(doc: CadDocument): void {
  let max = doc.nextId;
  const scan = (id: string) => {
    const suffix = Number(id.split('-').pop());
    if (Number.isInteger(suffix)) max = Math.max(max, suffix + 1);
  };
  for (const sketch of doc.sketches) {
    scan(sketch.id);
    for (const entity of sketch.entities) scan(entity.id);
  }
  for (const extrusion of doc.extrusions) scan(extrusion.id);
  doc.nextId = max;
}

function readId(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > 80) {
    throw new Error('This project file has a missing id.');
  }
  return value;
}

function readName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, 80);
  return trimmed || fallback;
}

function readPositiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new Error(`This project file has a bad ${label}.`);
  }
  return value;
}

function readVec2(value: unknown): Vec2 {
  if (!isRecord(value) || typeof value.x !== 'number' || typeof value.y !== 'number') {
    throw new Error('A point in this file is unreadable.');
  }
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) {
    throw new Error('A point in this file is not a real number.');
  }
  return { x: value.x, y: value.y };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
