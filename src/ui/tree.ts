/**
 * The feature tree on the left. It lists sketches and solids.
 * Clicking a row selects it. The app decides what selection means.
 */

import type { Selection } from '../types';
import { el } from './dom';

export type TreeItem = {
  selection: Selection;
  name: string;
  meta: string;
  swatch: 'sketch' | 'solid' | 'broken';
  editing: boolean;
  selected: boolean;
};

export function renderTree(
  host: HTMLElement,
  model: { sketches: TreeItem[]; solids: TreeItem[] },
  handlers: {
    onSelect(selection: Selection): void;
    onActivate(selection: Selection): void;
    onDelete(selection: Selection): void;
  },
): void {
  host.replaceChildren();
  host.append(section('Sketches', model.sketches, 'No sketches yet.', handlers));
  host.append(section('Solids', model.solids, 'No solids yet. Extrude a closed profile.', handlers));
}

function section(
  title: string,
  items: TreeItem[],
  empty: string,
  handlers: {
    onSelect(selection: Selection): void;
    onActivate(selection: Selection): void;
    onDelete(selection: Selection): void;
  },
): HTMLElement {
  const block = el('section', 'tree-section');
  block.append(el('h3', undefined, title));
  if (items.length === 0) {
    block.append(el('p', 'tree-empty', empty));
    return block;
  }
  const list = el('div', 'tree-list');
  for (const item of items) {
    const row = el('div', 'tree-row');
    if (item.selected) row.classList.add('is-selected');
    if (item.editing) row.classList.add('is-editing');
    const main = el('button', 'tree-main');
    main.type = 'button';
    const swatch = el('i', `swatch swatch-${item.swatch}`);
    const name = el('span', 'tree-name', item.name);
    const meta = el('span', 'tree-meta', item.meta);
    main.append(swatch, name, meta);
    if (item.editing) main.append(el('span', 'editing-pill', 'editing'));
    main.addEventListener('click', () => handlers.onSelect(item.selection));
    main.addEventListener('dblclick', () => handlers.onActivate(item.selection));
    const remove = el('button', 'tree-delete', '×');
    remove.type = 'button';
    remove.title = `Delete ${item.name}`;
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.onDelete(item.selection);
    });
    row.append(main, remove);
    list.append(row);
  }
  block.append(list);
  return block;
}
