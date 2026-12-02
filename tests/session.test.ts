import { describe, expect, it } from 'vitest';
import { createEmptyDocument, createSketch, addEntity, createExtrusion, removeSketch } from '../src/document';
import { HistoryStack } from '../src/history';
import { SketchSession } from '../src/sketch/session';
import { solidMeshFor } from '../src/solids';

describe('sketch session', () => {
  it('draws a rectangle from two clicks', () => {
    const session = new SketchSession();
    session.setTool('rectangle');
    expect(session.click({ x: 1, y: 2 }, false, 1)).toBeNull();
    const shape = session.click({ x: 11, y: 8 }, false, 1);
    expect(shape).toEqual({ kind: 'rectangle', corner: { x: 1, y: 2 }, width: 10, height: 6 });
  });

  it('locks a square when shift is held', () => {
    const session = new SketchSession();
    session.setTool('rectangle');
    session.click({ x: 0, y: 0 }, false, 1);
    const shape = session.click({ x: 10, y: 3 }, true, 1);
    expect(shape).toMatchObject({ width: 10, height: 10 });
  });

  it('places a typed rectangle at the origin', () => {
    const session = new SketchSession();
    session.setTool('rectangle');
    const shape = session.applyTyped({ width: 40, height: 20 }, { x: 100, y: 100 });
    expect(shape).toEqual({ kind: 'rectangle', corner: { x: 0, y: 0 }, width: 40, height: 20 });
  });

  it('places a typed circle at the origin and a typed line along X', () => {
    const session = new SketchSession();
    session.setTool('circle');
    expect(session.applyTyped({ radius: 8 }, null)).toMatchObject({ center: { x: 0, y: 0 }, radius: 8 });
    session.setTool('line');
    expect(session.applyTyped({ length: 15 }, null)).toEqual({
      kind: 'line',
      a: { x: 0, y: 0 },
      b: { x: 15, y: 0 },
    });
  });

  it('closes a polyline by clicking the first point and can finish open', () => {
    const session = new SketchSession();
    session.setTool('polyline');
    session.click({ x: 0, y: 0 }, false, 0.5);
    session.click({ x: 5, y: 0 }, false, 0.5);
    session.click({ x: 5, y: 4 }, false, 0.5);
    const closed = session.click({ x: 0.2, y: 0.1 }, false, 0.5);
    expect(closed).toMatchObject({ kind: 'polyline', closed: true });

    session.click({ x: 0, y: 0 }, false, 0.5);
    session.click({ x: 4, y: 0 }, false, 0.5);
    const open = session.finishOpen();
    expect(open).toMatchObject({ kind: 'polyline', closed: false });
  });

  it('locks a line to an axis with shift', () => {
    const session = new SketchSession();
    session.setTool('line');
    session.click({ x: 0, y: 0 }, false, 1);
    const shape = session.click({ x: 9, y: 2 }, true, 1);
    expect(shape).toEqual({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 9, y: 0 } });
  });
});

describe('feature names', () => {
  it('numbers sketches and extrusions from 1 even after other ids are used', () => {
    const doc = createEmptyDocument();
    const sketch = createSketch(doc, 'xy');
    addEntity(doc, sketch.id, { kind: 'rectangle', corner: { x: 0, y: 0 }, width: 10, height: 10 });
    const extrusion = createExtrusion(doc, sketch.id, [sketch.entities[0].id], 5);
    expect(sketch.name).toBe('Sketch 1');
    expect(extrusion?.name).toBe('Extrusion 1');
    expect(createSketch(doc, 'yz').name).toBe('Sketch 2');
  });
});

describe('document history', () => {
  it('undoes a sketch and an extrusion back to an empty document', () => {
    const history = new HistoryStack();
    let doc = createEmptyDocument();
    history.push(doc);
    doc = structuredClone(doc);
    const sketch = createSketch(doc, 'xy');
    addEntity(doc, sketch.id, { kind: 'rectangle', corner: { x: 0, y: 0 }, width: 40, height: 20 });
    const profileIds = [doc.sketches[0].entities[0].id];
    createExtrusion(doc, sketch.id, profileIds, 20);
    const mesh = solidMeshFor(doc, doc.extrusions[0]);
    expect(mesh).not.toBeNull();

    const undone = history.undo(doc);
    if (!undone) throw new Error('undo should return the empty document');
    expect(undone.sketches).toHaveLength(0);
    expect(undone.extrusions).toHaveLength(0);
    const redone = history.redo(undone);
    if (!redone) throw new Error('redo should restore the solid');
    expect(redone.extrusions).toHaveLength(1);
    removeSketch(redone, sketch.id);
    expect(redone.extrusions).toHaveLength(0);
  });
});
