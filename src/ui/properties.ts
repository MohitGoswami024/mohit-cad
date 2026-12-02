/**
 * The properties panel on the right.
 * Rename, edit a size, delete, or jump back into a sketch from here.
 */

import { findExtrusion, findSketch } from '../document';
import { formatMm } from '../format';
import { length2, sub2 } from '../geometry/vec';
import { detectProfiles, profileArea, sameEntityIds } from '../geometry/profiles';
import { PLANES } from '../geometry/planes';
import { profileForExtrusion } from '../solids';
import type { CadDocument, Selection } from '../types';
import { el, field, numberInput } from './dom';

export type PropertyHandlers = {
  onRenameSketch(id: string, name: string): void;
  onRenameExtrusion(id: string, name: string): void;
  onDepth(id: string, depth: number): void;
  onRectangle(sketchId: string, entityId: string, width: number, height: number): void;
  onCircle(sketchId: string, entityId: string, radius: number): void;
  onLine(sketchId: string, entityId: string, length: number): void;
  onDelete(): void;
  onEditSketch(id: string): void;
  onFinishSketch(): void;
  onExtrude(): void;
  onExportSelected(): void;
};

export function renderProperties(
  host: HTMLElement,
  state: { doc: CadDocument; selection: Selection; activeSketchId: string | null },
  handlers: PropertyHandlers,
): void {
  host.replaceChildren();
  const { doc, selection } = state;
  if (selection.kind === 'none') {
    host.append(el('p', 'muted', 'Select a sketch or a solid. Its name and sizes show up here.'));
    return;
  }
  if (selection.kind === 'sketch') {
    const sketch = findSketch(doc, selection.id);
    if (!sketch) return;
    const profiles = detectProfiles(sketch.entities);
    host.append(nameForm(sketch.name, (name) => handlers.onRenameSketch(sketch.id, name)));
    host.append(readout('Plane', `${PLANES[sketch.plane].label} — ${PLANES[sketch.plane].description}`));
    host.append(readout('Shapes', String(sketch.entities.length)));
    host.append(readout('Closed profiles', String(profiles.length)));
    const editing = state.activeSketchId === sketch.id;
    host.append(editing ? actionButton('Finish sketch', () => handlers.onFinishSketch(), true) : actionButton('Edit sketch', () => handlers.onEditSketch(sketch.id), true));
    if (profiles.length > 0) host.append(actionButton('Extrude', () => handlers.onExtrude(), false));
    host.append(actionButton('Delete sketch', () => handlers.onDelete(), false, true));
    return;
  }
  if (selection.kind === 'extrusion') {
    const extrusion = findExtrusion(doc, selection.id);
    if (!extrusion) return;
    const sketch = findSketch(doc, extrusion.sketchId);
    const profile = profileForExtrusion(doc, extrusion);
    host.append(nameForm(extrusion.name, (name) => handlers.onRenameExtrusion(extrusion.id, name)));
    host.append(readout('From', sketch ? sketch.name : 'Missing sketch'));
    if (!profile) {
      host.append(el('p', 'warning', 'The sketch changed, so this solid no longer has a closed shape. Undo, or delete the solid.'));
    } else {
      host.append(readout('Area', `${formatMm(profileArea(profile))} mm²`));
      host.append(readout('Volume', `${formatMm(profileArea(profile) * Math.abs(extrusion.depth))} mm³`));
    }
    const form = el('form', 'stack');
    const depth = numberInput(extrusion.depth);
    depth.id = 'property-depth';
    form.append(field('Depth (mm)', depth));
    form.append(el('p', 'help', 'Positive follows the plane normal. Press Enter or Update depth.'));
    form.append(submitButton('Update depth'));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = Number(depth.value);
      handlers.onDepth(extrusion.id, value);
    });
    host.append(form);
    if (sketch) {
      host.append(actionButton('Edit sketch', () => handlers.onEditSketch(sketch.id), false));
    }
    host.append(actionButton('Download STL', () => handlers.onExportSelected(), false));
    host.append(actionButton('Delete solid', () => handlers.onDelete(), false, true));
    return;
  }
  if (selection.kind === 'entity') {
    const sketch = findSketch(doc, selection.sketchId);
    const entity = sketch?.entities.find((item) => item.id === selection.entityId);
    if (!sketch || !entity) return;
    const title = entity.kind === 'line' ? 'Line' : entity.kind === 'polyline' ? 'Polyline' : entity.kind === 'rectangle' ? 'Rectangle' : 'Circle';
    host.append(el('h3', 'feature-heading', title));
    host.append(readout('Sketch', sketch.name));
    if (entity.kind === 'rectangle') {
      const form = el('form', 'stack');
      const width = numberInput(entity.width);
      const height = numberInput(entity.height);
      form.append(field('Width (mm)', width), field('Height (mm)', height));
      form.append(submitButton('Update size'));
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        handlers.onRectangle(sketch.id, entity.id, Number(width.value), Number(height.value));
      });
      host.append(form);
    } else if (entity.kind === 'circle') {
      const form = el('form', 'stack');
      const radius = numberInput(entity.radius);
      radius.min = '0';
      form.append(field('Radius (mm)', radius), readout('Centre', `${formatMm(entity.center.x)}, ${formatMm(entity.center.y)}`));
      form.append(submitButton('Update size'));
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        handlers.onCircle(sketch.id, entity.id, Number(radius.value));
      });
      host.append(form);
    } else if (entity.kind === 'line') {
      const form = el('form', 'stack');
      const length = numberInput(length2(sub2(entity.b, entity.a)));
      length.min = '0';
      form.append(field('Length (mm)', length));
      form.append(submitButton('Update length'));
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        handlers.onLine(sketch.id, entity.id, Number(length.value));
      });
      host.append(form);
    } else {
      host.append(readout('Points', String(entity.points.length)));
      host.append(readout('Closed', entity.closed ? 'Yes' : 'No'));
    }
    const ownsProfile = detectProfiles(sketch.entities).some((profile) => profile.entityIds.includes(entity.id));
    if (ownsProfile) host.append(actionButton('Extrude', () => handlers.onExtrude(), false));
    host.append(actionButton('Delete shape', () => handlers.onDelete(), false, true));
    return;
  }

  const sketch = findSketch(doc, selection.sketchId);
  const profile = sketch
    ? detectProfiles(sketch.entities).find((item) => sameEntityIds(item.entityIds, selection.entityIds))
    : undefined;
  host.append(el('h3', 'feature-heading', 'Closed profile'));
  if (!sketch || !profile) {
    host.append(el('p', 'warning', 'This profile is no longer closed.'));
    return;
  }
  host.append(readout('Sketch', sketch.name));
  host.append(readout('Area', `${formatMm(profileArea(profile))} mm²`));
  host.append(readout('Kind', profile.kind === 'circle' ? 'Circle' : `Polygon, ${profile.points.length} corners`));
  host.append(actionButton('Extrude', () => handlers.onExtrude(), true));
}

function nameForm(value: string, onSubmit: (name: string) => void): HTMLFormElement {
  const form = el('form', 'stack');
  const input = el('input');
  input.type = 'text';
  input.value = value;
  input.maxLength = 80;
  input.dataset.role = 'feature-name';
  form.append(field('Name', input));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit(input.value);
  });
  input.addEventListener('change', () => onSubmit(input.value));
  return form;
}

function readout(label: string, value: string): HTMLElement {
  const row = el('div', 'readout');
  row.append(el('span', undefined, label), el('strong', undefined, value));
  return row;
}

function actionButton(label: string, onClick: () => void, primary: boolean, danger = false): HTMLButtonElement {
  const button = el('button', primary ? 'solid-button' : danger ? 'danger-button' : 'text-button', label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function submitButton(label: string): HTMLButtonElement {
  const button = el('button', 'text-button', label);
  button.type = 'submit';
  return button;
}
