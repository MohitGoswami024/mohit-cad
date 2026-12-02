/**
 * Undo and redo by remembering whole documents.
 *
 * A CAD feature list can also be undone command by command. Snapshots
 * are simpler: before each change we keep a copy of the document, and
 * undo swaps that copy back. The documents are small (numbers, not
 * meshes), so the copies are cheap.
 */

import type { CadDocument } from './types';

const HISTORY_LIMIT = 100;

export class HistoryStack {
  private past: CadDocument[] = [];
  private future: CadDocument[] = [];

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Remember `before` and forget any redo states. Call this before the change. */
  push(before: CadDocument): void {
    this.past.push(structuredClone(before));
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
  }

  undo(current: CadDocument): CadDocument | null {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(structuredClone(current));
    return previous;
  }

  redo(current: CadDocument): CadDocument | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(structuredClone(current));
    return next;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}
