/**
 * Builds the page: toolbar, feature tree, viewport, properties, status bar.
 * The app fills these elements in. This file does not know about sketches.
 */

import { el } from './dom';

export type ToolName =
  | 'undo'
  | 'redo'
  | 'select'
  | 'sketch'
  | 'line'
  | 'polyline'
  | 'rectangle'
  | 'circle'
  | 'extrude'
  | 'measure'
  | 'fit'
  | 'front'
  | 'top'
  | 'right'
  | 'iso'
  | 'new'
  | 'open'
  | 'save'
  | 'stl'
  | 'finish';

const GROUPS: { action: ToolName; label: string; title: string }[][] = [
  [
    { action: 'undo', label: 'Undo', title: 'Undo (Ctrl+Z)' },
    { action: 'redo', label: 'Redo', title: 'Redo (Ctrl+Y)' },
  ],
  [
    { action: 'select', label: 'Select', title: 'Select (V)' },
    { action: 'sketch', label: 'Sketch', title: 'New sketch on a plane' },
  ],
  [
    { action: 'line', label: 'Line', title: 'Line (L). Hold Shift to lock horizontal or vertical.' },
    { action: 'polyline', label: 'Polyline', title: 'Polyline (P). Click the first point to close it.' },
    { action: 'rectangle', label: 'Rectangle', title: 'Rectangle (R). Hold Shift for a square.' },
    { action: 'circle', label: 'Circle', title: 'Circle (C)' },
  ],
  [
    { action: 'extrude', label: 'Extrude', title: 'Extrude a closed profile (E)' },
    { action: 'measure', label: 'Measure', title: 'Measure the distance between two points (M)' },
  ],
  [
    { action: 'fit', label: 'Fit', title: 'Fit everything in view (F)' },
    { action: 'front', label: 'Front', title: 'Front view (1)' },
    { action: 'top', label: 'Top', title: 'Top view (2)' },
    { action: 'right', label: 'Right', title: 'Right view (3)' },
    { action: 'iso', label: 'Iso', title: 'Isometric view (4)' },
  ],
  [
    { action: 'new', label: 'New', title: 'New project' },
    { action: 'open', label: 'Open', title: 'Open a JSON project (Ctrl+O)' },
    { action: 'save', label: 'Save', title: 'Save the project as JSON (Ctrl+S)' },
    { action: 'stl', label: 'STL', title: 'Download the solids as an STL file' },
  ],
];

export type Shell = {
  viewport: HTMLElement;
  tree: HTMLElement;
  properties: HTMLElement;
  coords: HTMLElement;
  hint: HTMLElement;
  snapToggle: HTMLInputElement;
  snapStep: HTMLSelectElement;
  dimensionBar: HTMLFormElement;
  dimensionFields: Record<'length' | 'width' | 'height' | 'radius', HTMLLabelElement>;
  planePicker: HTMLElement;
  extrudeDialog: HTMLFormElement;
  extrudeDepth: HTMLInputElement;
  extrudeSummary: HTMLElement;
  measureLabel: HTMLElement;
  emptyHint: HTMLElement;
  fileInput: HTMLInputElement;
  buttons: Record<ToolName, HTMLButtonElement>;
};

export function mountShell(root: HTMLElement): Shell {
  const app = el('div', 'app');
  const toolbar = el('header', 'toolbar');
  toolbar.append(brand());
  const tools = el('div', 'tools');
  const buttons = {} as Record<ToolName, HTMLButtonElement>;
  for (const group of GROUPS) {
    const wrap = el('div', 'tool-group');
    for (const item of group) {
      const button = el('button', 'tool-button', item.label);
      button.type = 'button';
      button.title = item.title;
      button.dataset.action = item.action;
      buttons[item.action] = button;
      wrap.append(button);
    }
    tools.append(wrap);
  }
  const finish = el('button', 'tool-button finish-button', 'Finish sketch');
  finish.type = 'button';
  finish.title = 'Leave the sketch and look at the part in 3D';
  finish.hidden = true;
  finish.dataset.action = 'finish';
  buttons.finish = finish;
  toolbar.append(tools, finish);

  const tree = el('aside', 'panel tree-panel');
  tree.append(el('h2', 'panel-title', 'Features'));
  const treeBody = el('div', 'tree-body');
  tree.append(treeBody);

  const viewport = el('main', 'viewport');
  const emptyHint = el('div', 'empty-hint');
  emptyHint.append(
    el('h2', undefined, 'Sketch a shape, then extrude it'),
    el('p', undefined, 'Pick a plane, draw a rectangle or a circle, and give it a depth in millimetres.'),
  );
  const emptyButton = el('button', 'solid-button', 'New sketch');
  emptyButton.type = 'button';
  emptyButton.id = 'empty-sketch';
  emptyHint.append(emptyButton);

  const planePicker = buildPlanePicker();
  const dimensionBar = buildDimensionBar();
  const extrudeDialog = buildExtrudeDialog();
  const measureLabel = el('div', 'measure-label', '');
  measureLabel.hidden = true;
  viewport.append(emptyHint, planePicker, dimensionBar.form, extrudeDialog.form, measureLabel);

  const properties = el('aside', 'panel properties-panel');
  properties.append(el('h2', 'panel-title', 'Properties'));
  const propertiesBody = el('div', 'properties-body');
  properties.append(propertiesBody);

  const status = el('footer', 'status');
  const coords = el('span', 'status-coords', 'X —  Y —  Z — mm');
  const hint = el('span', 'status-hint', '');
  const snapWrap = el('label', 'snap');
  const snapToggle = el('input');
  snapToggle.type = 'checkbox';
  snapToggle.checked = true;
  const snapStep = el('select');
  snapStep.innerHTML = '<option value="1">1 mm</option><option value="5" selected>5 mm</option><option value="10">10 mm</option>';
  snapWrap.append(snapToggle, el('span', undefined, 'Snap'), snapStep);
  const legend = el('span', 'axis-legend');
  legend.append(el('i', 'axis-x'), document.createTextNode('X'), el('i', 'axis-y'), document.createTextNode('Y'), el('i', 'axis-z'), document.createTextNode('Z'));
  status.append(coords, hint, snapWrap, legend);

  const fileInput = el('input', 'file-input');
  fileInput.type = 'file';
  fileInput.accept = 'application/json,.json';

  app.append(toolbar, tree, viewport, properties, status, fileInput);
  root.append(app);

  emptyButton.addEventListener('click', () => buttons.sketch.click());

  return {
    viewport,
    tree: treeBody,
    properties: propertiesBody,
    coords,
    hint,
    snapToggle,
    snapStep,
    dimensionBar: dimensionBar.form,
    dimensionFields: dimensionBar.fields,
    planePicker,
    extrudeDialog: extrudeDialog.form,
    extrudeDepth: extrudeDialog.depth,
    extrudeSummary: extrudeDialog.summary,
    measureLabel,
    emptyHint,
    fileInput,
    buttons,
  };
}

function brand(): HTMLElement {
  const wrap = el('div', 'brand');
  wrap.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 24 V8 H24" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M7 24 L20 29" fill="none" stroke="#7dcea0" stroke-width="2.2"/></svg>`;
  const text = el('div', 'brand-text');
  text.append(el('strong', undefined, 'Fieldline'), el('span', undefined, 'mm sketches'));
  wrap.append(text);
  return wrap;
}

function buildPlanePicker(): HTMLElement {
  const picker = el('div', 'modal');
  picker.id = 'plane-picker';
  picker.hidden = true;
  const card = el('div', 'dialog-card');
  card.append(
    el('h2', undefined, 'Choose a sketch plane'),
    el('p', undefined, 'The shape lies flat on this plane. After you extrude, you can orbit the solid.'),
  );
  const choices = el('div', 'plane-choices');
  const planes: { id: string; title: string; copy: string }[] = [
    { id: 'xy', title: 'XY', copy: 'Top plane. Normal points up, along Z.' },
    { id: 'yz', title: 'YZ', copy: 'Right plane. Normal points along X.' },
    { id: 'xz', title: 'XZ', copy: 'Front plane. Normal points along −Y.' },
  ];
  for (const plane of planes) {
    const button = el('button', 'plane-choice');
    button.type = 'button';
    button.dataset.plane = plane.id;
    button.id = `plane-${plane.id}`;
    button.append(el('strong', undefined, plane.title), el('span', undefined, plane.copy));
    choices.append(button);
  }
  const cancel = el('button', 'text-button', 'Cancel');
  cancel.type = 'button';
  cancel.id = 'plane-cancel';
  card.append(choices, cancel);
  picker.append(card);
  return picker;
}

function buildDimensionBar(): {
  form: HTMLFormElement;
  fields: Record<'length' | 'width' | 'height' | 'radius', HTMLLabelElement>;
} {
  const form = el('form', 'dimension-bar');
  form.hidden = true;
  const specs = [
    ['length', 'Length'],
    ['width', 'Width'],
    ['height', 'Height'],
    ['radius', 'Radius'],
  ] as const;
  const fields = {} as Record<'length' | 'width' | 'height' | 'radius', HTMLLabelElement>;
  for (const [name, label] of specs) {
    const wrap = el('label', 'dim-field');
    wrap.dataset.field = name;
    const input = el('input');
    input.type = 'number';
    input.step = '0.1';
    input.name = name;
    input.id = `dim-${name}`;
    input.autocomplete = 'off';
    if (name === 'length' || name === 'radius') input.min = '0';
    const row = el('span', 'dim-row');
    row.append(input, el('span', 'unit', 'mm'));
    wrap.append(el('span', undefined, label), row);
    fields[name] = wrap;
    form.append(wrap);
  }
  const apply = el('button', 'solid-button', 'Apply');
  apply.type = 'submit';
  form.append(apply);
  return { form, fields };
}

function buildExtrudeDialog(): { form: HTMLFormElement; depth: HTMLInputElement; summary: HTMLElement } {
  const form = el('form', 'modal');
  form.id = 'extrude-dialog';
  form.hidden = true;
  const card = el('div', 'dialog-card');
  card.append(el('h2', undefined, 'Extrude'));
  const summary = el('p');
  summary.id = 'extrude-summary';
  summary.textContent = 'Turn the closed profile into a solid.';
  const depthLabel = el('label', 'field');
  const depth = el('input');
  depth.type = 'number';
  depth.step = '0.1';
  depth.value = '20';
  depth.id = 'extrude-depth';
  depthLabel.append(el('span', 'field-label', 'Depth'), depth, el('span', 'unit', 'mm'));
  const help = el(
    'p',
    'help',
    'Positive depth follows the plane normal. On XY that is up. Negative depth goes the other way.',
  );
  const flip = el('button', 'text-button', 'Flip direction');
  flip.type = 'button';
  flip.id = 'extrude-flip';
  const actions = el('div', 'dialog-actions');
  const cancel = el('button', 'text-button', 'Cancel');
  cancel.type = 'button';
  cancel.id = 'extrude-cancel';
  const create = el('button', 'solid-button', 'Create solid');
  create.type = 'submit';
  actions.append(cancel, create);
  card.append(summary, depthLabel, help, flip, actions);
  form.append(card);
  return { form, depth, summary };
}
