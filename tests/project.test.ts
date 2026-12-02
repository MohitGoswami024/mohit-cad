import { describe, expect, it } from 'vitest';
import { addEntity, createEmptyDocument, createExtrusion, createSketch } from '../src/document';
import { extrudeProfile } from '../src/geometry/mesh';
import { PLANES } from '../src/geometry/planes';
import { meshToStlBinary } from '../src/io/stl';
import { parseProject, serializeProject } from '../src/io/project-file';

describe('project files', () => {
  it('round-trips a sketch and an extrusion', () => {
    const doc = createEmptyDocument();
    const sketch = createSketch(doc, 'xz');
    addEntity(doc, sketch.id, { kind: 'circle', center: { x: 2, y: 3 }, radius: 4 });
    createExtrusion(doc, sketch.id, [sketch.entities[0].id], -12);
    const loaded = parseProject(serializeProject(doc));
    expect(loaded.sketches[0].plane).toBe('xz');
    expect(loaded.sketches[0].entities[0]).toMatchObject({ kind: 'circle', radius: 4 });
    expect(loaded.extrusions[0].depth).toBe(-12);
    expect(loaded.nextId).toBe(doc.nextId);
    expect(loaded.sketches[0].entities[0].id).toBe(doc.sketches[0].entities[0].id);
  });

  it('rejects a file that is not a Fieldline project', () => {
    expect(() => parseProject('{"hello":1}')).toThrow(/Fieldline/);
    expect(() => parseProject('not json')).toThrow(/JSON/);
  });
});

describe('STL export', () => {
  it('writes one 50-byte record per triangle', () => {
    const mesh = extrudeProfile(
      {
        kind: 'polygon',
        entityIds: ['box'],
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 20 },
          { x: 0, y: 20 },
        ],
      },
      PLANES.xy,
      30,
    );
    const triangles = mesh.positions.length / 9;
    const buffer = meshToStlBinary([{ name: 'Extrusion 1', positions: mesh.positions }]);
    expect(buffer.byteLength).toBe(84 + triangles * 50);
    const view = new DataView(buffer);
    expect(view.getUint32(80, true)).toBe(triangles);
    const header = new TextDecoder().decode(buffer.slice(0, 12));
    expect(header.startsWith('Fieldline')).toBe(true);
  });
});
