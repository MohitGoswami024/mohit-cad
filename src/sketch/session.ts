/**
 * The drawing tools, kept separate from the mouse and the 3D view
 * so they can be tested with plain numbers.
 *
 * A click either starts a shape or finishes one. Typed sizes go through
 * `applyTyped` and are not snapped to the grid.
 */

import type { DrawTool, EntityDraft, PreviewShape, Vec2 } from '../types';
import { copy2, dist2, length2, sub2 } from '../geometry/vec';

export type TypedSizes = {
  length?: number;
  width?: number;
  height?: number;
  radius?: number;
};

type Draft =
  | { kind: 'line'; start: Vec2 }
  | { kind: 'polyline'; points: Vec2[] }
  | { kind: 'rectangle'; anchor: Vec2 }
  | { kind: 'circle'; center: Vec2 };

const MIN_LENGTH = 1e-4;

function axisPoint(start: Vec2, point: Vec2): Vec2 {
  if (Math.abs(point.x - start.x) >= Math.abs(point.y - start.y)) {
    return { x: point.x, y: start.y };
  }
  return { x: start.x, y: point.y };
}

function squarePoint(anchor: Vec2, point: Vec2): Vec2 {
  const width = point.x - anchor.x;
  const height = point.y - anchor.y;
  const size = Math.max(Math.abs(width), Math.abs(height));
  const signX = Math.sign(width || 1);
  const signY = Math.sign(height || 1);
  return { x: anchor.x + signX * size, y: anchor.y + signY * size };
}

export class SketchSession {
  tool: DrawTool = 'select';
  private draft: Draft | null = null;

  get hasDraft(): boolean {
    return this.draft !== null;
  }

  setTool(tool: DrawTool): void {
    this.tool = tool;
    this.draft = null;
  }

  cancel(): void {
    this.draft = null;
  }

  /** Points the cursor should stick to, such as the start of the current line. */
  snapTargets(): Vec2[] {
    if (!this.draft) return [];
    switch (this.draft.kind) {
      case 'line':
        return [copy2(this.draft.start)];
      case 'polyline':
        return this.draft.points.map(copy2);
      case 'rectangle':
        return [copy2(this.draft.anchor)];
      case 'circle':
        return [copy2(this.draft.center)];
      default:
        return [];
    }
  }

  /**
   * Sizes currently implied by the mouse, so the dimension boxes can
   * show them while you move. Returns null if a shape has not started.
   */
  liveSizes(cursor: Vec2 | null, shift: boolean): TypedSizes | null {
    if (!cursor || !this.draft) return null;
    if (this.draft.kind === 'line' && this.tool === 'line') {
      const end = shift ? axisPoint(this.draft.start, cursor) : cursor;
      return { length: dist2(this.draft.start, end) };
    }
    if (this.draft.kind === 'rectangle' && this.tool === 'rectangle') {
      const corner = shift ? squarePoint(this.draft.anchor, cursor) : cursor;
      return {
        width: corner.x - this.draft.anchor.x,
        height: corner.y - this.draft.anchor.y,
      };
    }
    if (this.draft.kind === 'circle' && this.tool === 'circle') {
      return { radius: dist2(this.draft.center, cursor) };
    }
    return null;
  }

  preview(cursor: Vec2 | null, shift: boolean): PreviewShape | null {
    if (!cursor || !this.draft) return null;
    if (this.draft.kind === 'line' && this.tool === 'line') {
      const end = shift ? axisPoint(this.draft.start, cursor) : cursor;
      return { kind: 'line', a: copy2(this.draft.start), b: end };
    }
    if (this.draft.kind === 'polyline' && this.tool === 'polyline') {
      const points = this.draft.points;
      const last = points[points.length - 1];
      const end = shift ? axisPoint(last, cursor) : cursor;
      const closed = points.length >= 3 && dist2(end, points[0]) <= MIN_LENGTH;
      return { kind: 'polyline', points: [...points.map(copy2), end], closed };
    }
    if (this.draft.kind === 'rectangle' && this.tool === 'rectangle') {
      const corner = shift ? squarePoint(this.draft.anchor, cursor) : cursor;
      return {
        kind: 'rectangle',
        corner: copy2(this.draft.anchor),
        width: corner.x - this.draft.anchor.x,
        height: corner.y - this.draft.anchor.y,
      };
    }
    if (this.draft.kind === 'circle' && this.tool === 'circle') {
      return {
        kind: 'circle',
        center: copy2(this.draft.center),
        radius: dist2(this.draft.center, cursor),
      };
    }
    return null;
  }

  /**
   * One click of the active tool.
   * `closeTolerance` is how close a polyline click must be to the
   * first point to close the loop, in millimetres on the sketch.
   */
  click(point: Vec2, shift: boolean, closeTolerance: number): EntityDraft | null {
    const here = copy2(point);
    if (this.tool === 'line') return this.clickLine(here, shift);
    if (this.tool === 'polyline') return this.clickPolyline(here, shift, closeTolerance);
    if (this.tool === 'rectangle') return this.clickRectangle(here, shift);
    if (this.tool === 'circle') return this.clickCircle(here);
    return null;
  }

  /**
   * Build a shape from typed millimetres.
   * If a click already set the start point, the size is measured from there.
   * Otherwise the shape is placed at the sketch origin (0, 0), and a line
   * runs along the sketch's X axis. `cursor` is only used as the direction
   * of a line that already has a start point.
   */
  applyTyped(values: TypedSizes, cursor: Vec2 | null): EntityDraft | null {
    if (this.tool === 'line') return this.applyLine(values.length, cursor);
    if (this.tool === 'rectangle') return this.applyRectangle(values.width, values.height);
    if (this.tool === 'circle') return this.applyCircle(values.radius);
    return null;
  }

  /** Enter finishes an open polyline that already has two points. */
  finishOpen(): EntityDraft | null {
    if (this.draft?.kind !== 'polyline' || this.draft.points.length < 2) return null;
    const entity: EntityDraft = {
      kind: 'polyline',
      points: this.draft.points.map(copy2),
      closed: false,
    };
    this.draft = null;
    return entity;
  }

  /** Backspace removes the last polyline point. Returns true if it did. */
  backspace(): boolean {
    if (this.draft?.kind !== 'polyline') return false;
    this.draft.points.pop();
    if (this.draft.points.length === 0) this.draft = null;
    return true;
  }

  private clickLine(point: Vec2, shift: boolean): EntityDraft | null {
    if (this.draft?.kind !== 'line') {
      this.draft = { kind: 'line', start: point };
      return null;
    }
    const end = shift ? axisPoint(this.draft.start, point) : point;
    if (dist2(this.draft.start, end) < MIN_LENGTH) return null;
    const entity: EntityDraft = { kind: 'line', a: copy2(this.draft.start), b: copy2(end) };
    this.draft = null;
    return entity;
  }

  private clickPolyline(point: Vec2, shift: boolean, closeTolerance: number): EntityDraft | null {
    if (this.draft?.kind !== 'polyline') {
      this.draft = { kind: 'polyline', points: [point] };
      return null;
    }
    const points = this.draft.points;
    const last = points[points.length - 1];
    const next = shift ? axisPoint(last, point) : point;
    if (points.length >= 3 && dist2(next, points[0]) <= Math.max(closeTolerance, MIN_LENGTH)) {
      const entity: EntityDraft = { kind: 'polyline', points: points.map(copy2), closed: true };
      this.draft = null;
      return entity;
    }
    if (dist2(next, last) < MIN_LENGTH) return null;
    points.push(copy2(next));
    return null;
  }

  private clickRectangle(point: Vec2, shift: boolean): EntityDraft | null {
    if (this.draft?.kind !== 'rectangle') {
      this.draft = { kind: 'rectangle', anchor: point };
      return null;
    }
    const corner = shift ? squarePoint(this.draft.anchor, point) : point;
    const width = corner.x - this.draft.anchor.x;
    const height = corner.y - this.draft.anchor.y;
    if (Math.abs(width) < MIN_LENGTH || Math.abs(height) < MIN_LENGTH) return null;
    const entity: EntityDraft = { kind: 'rectangle', corner: copy2(this.draft.anchor), width, height };
    this.draft = null;
    return entity;
  }

  private clickCircle(point: Vec2): EntityDraft | null {
    if (this.draft?.kind !== 'circle') {
      this.draft = { kind: 'circle', center: point };
      return null;
    }
    const radius = dist2(this.draft.center, point);
    if (radius < MIN_LENGTH) return null;
    const entity: EntityDraft = { kind: 'circle', center: copy2(this.draft.center), radius };
    this.draft = null;
    return entity;
  }

  private applyLine(length: number | undefined, cursor: Vec2 | null): EntityDraft | null {
    if (length === undefined || !Number.isFinite(length) || length <= 0) return null;
    const start = this.draft?.kind === 'line' ? copy2(this.draft.start) : { x: 0, y: 0 };
    let direction = { x: 1, y: 0 };
    if (cursor && this.draft?.kind === 'line') {
      const delta = sub2(cursor, start);
      if (length2(delta) > MIN_LENGTH) direction = delta;
    }
    const scale = length / length2(direction);
    const entity: EntityDraft = {
      kind: 'line',
      a: start,
      b: { x: start.x + direction.x * scale, y: start.y + direction.y * scale },
    };
    this.draft = null;
    return entity;
  }

  private applyRectangle(width: number | undefined, height: number | undefined): EntityDraft | null {
    if (width === undefined || height === undefined) return null;
    if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
    if (Math.abs(width) < MIN_LENGTH || Math.abs(height) < MIN_LENGTH) return null;
    const corner = this.draft?.kind === 'rectangle' ? copy2(this.draft.anchor) : { x: 0, y: 0 };
    this.draft = null;
    return { kind: 'rectangle', corner, width, height };
  }

  private applyCircle(radius: number | undefined): EntityDraft | null {
    if (radius === undefined || !Number.isFinite(radius) || radius <= 0) return null;
    const center = this.draft?.kind === 'circle' ? copy2(this.draft.center) : { x: 0, y: 0 };
    this.draft = null;
    return { kind: 'circle', center, radius };
  }
}
