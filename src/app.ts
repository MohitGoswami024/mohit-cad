/**
 * Fieldline starts here.
 *
 * The document (see document.ts) is the source of truth: sketches and
 * extrusions, stored as plain numbers in millimetres. This file listens
 * to the toolbar, the mouse, and the keyboard, changes the document,
 * then asks the viewer and the panels to draw the new state.
 *
 * Undo keeps a copy of the document from before each change.
 */

import {
  addEntity,
  createEmptyDocument,
  createExtrusion,
  createSketch,
  findExtrusion,
  findSketch,
  removeEntity,
  removeExtrusion,
  removeSketch,
  renameExtrusion,
  renameSketch,
  setCircleRadius,
  setExtrusionDepth,
  setLineLength,
  setRectangleSize,
} from './document';
import { formatMm, fileSlug } from './format';
import { detectProfiles, distanceToEntity, entitySnapPoints, profileArea, sameEntityIds } from './geometry/profiles';
import { pointInPolygon } from './geometry/polygon';
import { PLANES, toSketch, toWorld, type PlaneId } from './geometry/planes';
import { snapPoint } from './geometry/snap';
import { copy2, dist2, dist3, type Vec2, type Vec3 } from './geometry/vec';
import { HistoryStack } from './history';
import { downloadBlob } from './io/download';
import { parseProject, serializeProject } from './io/project-file';
import { meshToStlBinary } from './io/stl';
import { meshKernel } from './kernel/kernel';
import { measureSnapPoints } from './measure';
import { SketchSession, type TypedSizes } from './sketch/session';
import { sketchSegments } from './sketch/segments';
import { profileForExtrusion, solidMeshFor } from './solids';
import type { CadDocument, DrawTool, EntityDraft, PreviewShape, Selection, Sketch } from './types';
import { mountShell, type ToolName } from './ui/shell';
import { renderProperties } from './ui/properties';
import { renderTree, type TreeItem } from './ui/tree';
import { Viewer, type NdcPoint } from './viewer/viewer';

export function startApp(root: HTMLElement): void {
  const shell = mountShell(root);
  const viewer = new Viewer(shell.viewport, shell.measureLabel);
  const session = new SketchSession();
  const history = new HistoryStack();

  let doc = createEmptyDocument();
  let selection: Selection = { kind: 'none' };
  let tool: DrawTool = 'select';
  let activeSketchId: string | null = null;
  let snapEnabled = true;
  let snapStep = 5;
  let cursorSketch: Vec2 | null = null;
  let shiftDown = false;
  let flash: string | null = null;
  let generation = 0;
  let panelKey = '';
  let planeHover: PlaneId | null = null;
  let extrudeTarget: { sketchId: string; entityIds: string[] } | null = null;
  let toolAfterSketch: DrawTool | null = null;
  let measurePoints: Vec3[] = [];
  let gesture: { x: number; y: number; moved: boolean; startedDraft: boolean } | null = null;
  // Selection is not stored inside the document, so undo keeps its own copies.
  const selectionPast: Selection[] = [];
  const selectionFuture: Selection[] = [];

  const dimensionInputs = {
    length: inputNamed('length'),
    width: inputNamed('width'),
    height: inputNamed('height'),
    radius: inputNamed('radius'),
  };

  function inputNamed(name: 'length' | 'width' | 'height' | 'radius'): HTMLInputElement {
    const input = shell.dimensionFields[name].querySelector('input');
    if (!(input instanceof HTMLInputElement)) throw new Error(`Missing ${name} input`);
    return input;
  }

  function activeSketch(): Sketch | null {
    return activeSketchId ? findSketch(doc, activeSketchId) ?? null : null;
  }

  function setFlash(message: string): void {
    flash = message;
    updateStatus();
  }

  function rememberSelection(): void {
    selectionPast.push(structuredClone(selection));
    if (selectionPast.length > 100) selectionPast.shift();
    selectionFuture.length = 0;
  }

  function changeDocument(mutator: (draft: CadDocument) => void, after?: () => void): void {
    rememberSelection();
    history.push(doc);
    const draft = structuredClone(doc);
    mutator(draft);
    doc = draft;
    generation += 1;
    after?.();
    refresh();
  }

  function refresh(): void {
    if (!selectionStillValid()) selection = { kind: 'none' };
    viewer.sync({
      doc,
      activeSketchId,
      selection,
      gridStep: snapEnabled ? snapStep : 10,
      planesEmphasized: !shell.planePicker.hidden,
      hoveredPlane: planeHover,
    });
    renderTree(shell.tree, treeModel(), {
      onSelect: (next) => {
        selection = next;
        refresh();
      },
      onActivate: (next) => {
        if (next.kind === 'sketch') activateSketch(next.id);
        if (next.kind === 'extrusion') {
          selection = next;
          refresh();
          viewer.fit();
        }
      },
      onDelete: (next) => deleteSelection(next),
    });
    const key = `${generation}|${selectionKey(selection)}|${activeSketchId ?? ''}`;
    if (key !== panelKey) {
      panelKey = key;
      renderProperties(shell.properties, { doc, selection, activeSketchId }, propertyHandlers);
    }
    updateChrome();
  }

  function updateChrome(): void {
    const activeTools: ToolName[] = ['select', 'line', 'polyline', 'rectangle', 'circle', 'measure'];
    for (const name of activeTools) {
      shell.buttons[name].classList.toggle('is-active', tool === name);
    }
    shell.buttons.undo.disabled = !history.canUndo;
    shell.buttons.redo.disabled = !history.canRedo;
    shell.buttons.finish.hidden = activeSketchId === null;
    const showSizes = activeSketchId !== null && (tool === 'line' || tool === 'rectangle' || tool === 'circle');
    shell.dimensionBar.hidden = !showSizes;
    shell.dimensionFields.length.hidden = tool !== 'line';
    shell.dimensionFields.width.hidden = tool !== 'rectangle';
    shell.dimensionFields.height.hidden = tool !== 'rectangle';
    shell.dimensionFields.radius.hidden = tool !== 'circle';
    shell.emptyHint.hidden = doc.sketches.length > 0 || !shell.planePicker.hidden;
    if (activeSketchId && isDrawTool(tool)) viewer.canvas.style.cursor = 'crosshair';
    else if (tool === 'measure') viewer.canvas.style.cursor = 'crosshair';
    else viewer.canvas.style.cursor = 'grab';
    updateStatus();
  }

  function updateStatus(): void {
    shell.hint.textContent = flash ?? currentHint();
  }

  function currentHint(): string {
    if (!shell.planePicker.hidden) return 'Choose a plane. XY is the ground, XZ is the front, YZ is the side.';
    if (!shell.extrudeDialog.hidden) return 'Type a depth in millimetres. Positive follows the plane normal.';
    if (tool === 'measure') {
      if (measurePoints.length === 1) return 'Pick the second point.';
      if (measurePoints.length === 2) {
        return `Distance ${formatMm(dist3(measurePoints[0], measurePoints[1]))} mm. Click to start another measurement.`;
      }
      return 'Click two points. Corners snap when the cursor is close.';
    }
    if (activeSketchId) return sketchHint();
    if (doc.sketches.length === 0) return 'Click Sketch, pick a plane, and draw a closed shape. Left-drag orbits.';
    return 'Left-drag orbits. Right-drag pans. Scroll zooms. Ctrl+Z undoes.';
  }

  function sketchHint(): string {
    if (tool === 'line') return 'Click two points, or type a length and Apply. Hold Shift for horizontal or vertical.';
    if (tool === 'polyline') return 'Click each corner. Click the first point to close it. Enter keeps it open. Backspace undoes a point.';
    if (tool === 'rectangle') return 'Click two corners, or type width and height and Apply. The typed rectangle starts at 0, 0. Hold Shift for a square.';
    if (tool === 'circle') return 'Click the centre and a point on the edge, or type a radius and Apply. A typed circle is centred at 0, 0.';
    if (tool === 'select') return 'Click a shape, or click inside a closed profile to choose it. Then Extrude.';
    return 'Choose Line, Polyline, Rectangle, or Circle.';
  }

  function selectionStillValid(): boolean {
    const current = selection;
    if (current.kind === 'none') return true;
    if (current.kind === 'sketch') return Boolean(findSketch(doc, current.id));
    if (current.kind === 'extrusion') return Boolean(findExtrusion(doc, current.id));
    const sketch = findSketch(doc, current.sketchId);
    if (!sketch) return false;
    if (current.kind === 'entity') return sketch.entities.some((entity) => entity.id === current.entityId);
    return detectProfiles(sketch.entities).some((profile) => sameEntityIds(profile.entityIds, current.entityIds));
  }

  function treeModel(): { sketches: TreeItem[]; solids: TreeItem[] } {
    return {
      sketches: doc.sketches.map((sketch) => {
        const profiles = detectProfiles(sketch.entities).length;
        const selected =
          (selection.kind === 'sketch' && selection.id === sketch.id) ||
          ((selection.kind === 'entity' || selection.kind === 'profile') && selection.sketchId === sketch.id);
        return {
          selection: { kind: 'sketch', id: sketch.id },
          name: sketch.name,
          meta: `${PLANES[sketch.plane].label} · ${profiles} closed`,
          swatch: 'sketch',
          editing: activeSketchId === sketch.id,
          selected,
        };
      }),
      solids: doc.extrusions.map((extrusion) => {
        const healthy = Boolean(profileForExtrusion(doc, extrusion));
        return {
          selection: { kind: 'extrusion', id: extrusion.id },
          name: extrusion.name,
          meta: healthy ? `${formatMm(extrusion.depth)} mm` : 'needs sketch',
          swatch: healthy ? 'solid' : 'broken',
          editing: false,
          selected: selection.kind === 'extrusion' && selection.id === extrusion.id,
        };
      }),
    };
  }

  const propertyHandlers = {
    onRenameSketch(id: string, name: string) {
      const sketch = findSketch(doc, id);
      const cleaned = name.trim();
      if (!sketch || cleaned === '' || cleaned === sketch.name) return;
      changeDocument((draft) => renameSketch(draft, id, cleaned));
    },
    onRenameExtrusion(id: string, name: string) {
      const extrusion = findExtrusion(doc, id);
      const cleaned = name.trim();
      if (!extrusion || cleaned === '' || cleaned === extrusion.name) return;
      changeDocument((draft) => renameExtrusion(draft, id, cleaned));
    },
    onDepth(id: string, depth: number) {
      const extrusion = findExtrusion(doc, id);
      if (!extrusion) return;
      if (!Number.isFinite(depth) || depth === 0) {
        setFlash('Depth has to be a number other than zero.');
        return;
      }
      if (extrusion.depth === depth) return;
      changeDocument((draft) => setExtrusionDepth(draft, id, depth));
      setFlash(`Depth is ${formatMm(depth)} mm.`);
    },
    onRectangle(sketchId: string, entityId: string, width: number, height: number) {
      const sketch = findSketch(doc, sketchId);
      const entity = sketch?.entities.find((item) => item.id === entityId);
      if (!entity || entity.kind !== 'rectangle') return;
      if (!Number.isFinite(width) || !Number.isFinite(height) || Math.abs(width) < 1e-6 || Math.abs(height) < 1e-6) {
        setFlash('Width and height both have to be non-zero.');
        return;
      }
      if (entity.width === width && entity.height === height) return;
      changeDocument((draft) => setRectangleSize(draft, sketchId, entityId, width, height));
      setFlash('Updated the rectangle.');
    },
    onCircle(sketchId: string, entityId: string, radius: number) {
      const sketch = findSketch(doc, sketchId);
      const entity = sketch?.entities.find((item) => item.id === entityId);
      if (!entity || entity.kind !== 'circle') return;
      if (!Number.isFinite(radius) || radius <= 0) {
        setFlash('Radius has to be greater than zero.');
        return;
      }
      if (entity.radius === radius) return;
      changeDocument((draft) => setCircleRadius(draft, sketchId, entityId, radius));
      setFlash('Updated the circle.');
    },
    onLine(sketchId: string, entityId: string, length: number) {
      const sketch = findSketch(doc, sketchId);
      const entity = sketch?.entities.find((item) => item.id === entityId);
      if (!entity || entity.kind !== 'line') return;
      if (!Number.isFinite(length) || length <= 0) {
        setFlash('Length has to be greater than zero.');
        return;
      }
      changeDocument((draft) => setLineLength(draft, sketchId, entityId, length));
      setFlash('Updated the line.');
    },
    onDelete() {
      deleteSelection(selection);
    },
    onEditSketch(id: string) {
      activateSketch(id);
    },
    onFinishSketch() {
      finishSketch();
    },
    onExtrude() {
      requestExtrude();
    },
    onExportSelected() {
      if (selection.kind !== 'extrusion') return;
      exportStl([selection.id]);
    },
  };

  function activateSketch(id: string): void {
    const sketch = findSketch(doc, id);
    if (!sketch) return;
    activeSketchId = id;
    selection = { kind: 'sketch', id };
    closePlanePicker();
    const next = toolAfterSketch && isDrawTool(toolAfterSketch) ? toolAfterSketch : isDrawTool(tool) ? tool : 'select';
    toolAfterSketch = null;
    tool = next;
    session.setTool(tool);
    clearDimensionInputs();
    viewer.enterSketch(sketch.plane);
    refresh();
    refreshPreview();
    setFlash(`Sketching on the ${PLANES[sketch.plane].label} plane. ${sketchHint()}`);
  }

  function finishSketch(): void {
    if (!activeSketchId) return;
    activeSketchId = null;
    tool = 'select';
    session.setTool('select');
    cursorSketch = null;
    clearDimensionInputs();
    viewer.leaveSketch();
    viewer.setPreview(null, null);
    refresh();
    viewer.fit();
  }

  function beginSketch(plane: PlaneId): void {
    let id = '';
    changeDocument((draft) => {
      id = createSketch(draft, plane).id;
    });
    activateSketch(id);
  }

  function openPlanePicker(): void {
    shell.planePicker.hidden = false;
    viewer.setPlanesEmphasized(true);
    refresh();
  }

  function closePlanePicker(): void {
    shell.planePicker.hidden = true;
    planeHover = null;
    viewer.setPlanesEmphasized(false);
    viewer.setHoveredPlane(null);
  }

  function deleteSelection(target: Selection): void {
    if (target.kind === 'none' || target.kind === 'profile') {
      setFlash('Select a sketch, a drawn shape, or a solid. Delete removes it, and Ctrl+Z brings it back.');
      return;
    }
    if (target.kind === 'sketch') {
      const name = findSketch(doc, target.id)?.name ?? 'Sketch';
      if (activeSketchId === target.id) {
        activeSketchId = null;
        tool = 'select';
        session.setTool('select');
        viewer.leaveSketch();
        viewer.setPreview(null, null);
      }
      selection = target;
      changeDocument((draft) => removeSketch(draft, target.id));
      setFlash(`Deleted ${name}. Ctrl+Z brings it back.`);
      return;
    }
    if (target.kind === 'entity') {
      selection = target;
      changeDocument((draft) => removeEntity(draft, target.sketchId, target.entityId));
      setFlash('Deleted the shape. Ctrl+Z brings it back.');
      refreshPreview();
      return;
    }
    const name = findExtrusion(doc, target.id)?.name ?? 'Solid';
    selection = target;
    changeDocument((draft) => removeExtrusion(draft, target.id));
    setFlash(`Deleted ${name}. Ctrl+Z brings it back.`);
  }

  function commitEntity(entity: EntityDraft): void {
    const sketchId = activeSketchId;
    if (!sketchId) return;
    let entityId = '';
    changeDocument(
      (draft) => {
        entityId = addEntity(draft, sketchId, entity)?.id ?? '';
      },
      () => {
        const sketch = findSketch(doc, sketchId);
        const profiles = sketch ? detectProfiles(sketch.entities).filter((profile) => profile.entityIds.includes(entityId)) : [];
        if (profiles.length === 1) {
          selection = { kind: 'profile', sketchId, entityIds: profiles[0].entityIds };
          const area = formatMm(profileArea(profiles[0]));
          flash = `Closed profile, area ${area} mm². Click Extrude to give it a depth.`;
        } else if (entity.kind === 'polyline' && !entity.closed) {
          selection = { kind: 'entity', sketchId, entityId };
          flash = 'Open chain. Click the first point to close it, or press Enter to keep it open.';
        } else {
          selection = { kind: 'entity', sketchId, entityId };
          flash = 'Shape added.';
        }
        clearDimensionInputs();
      },
    );
    refreshPreview();
  }

  function requestExtrude(): void {
    const target = resolveExtrudeTarget();
    if (!target) return;
    const sketch = findSketch(doc, target.sketchId);
    extrudeTarget = target;
    shell.extrudeSummary.textContent = sketch
      ? `Extrude the closed profile in ${sketch.name} along the ${PLANES[sketch.plane].label} normal.`
      : 'Extrude the closed profile.';
    if (shell.extrudeDepth.value.trim() === '' || shell.extrudeDepth.value === '0') shell.extrudeDepth.value = '20';
    shell.extrudeDialog.hidden = false;
    flash = null;
    updateGhost();
    refresh();
    shell.extrudeDepth.focus();
    shell.extrudeDepth.select();
  }

  function resolveExtrudeTarget(): { sketchId: string; entityIds: string[] } | null {
    const current = selection;
    if (current.kind === 'profile') return { sketchId: current.sketchId, entityIds: current.entityIds };
    if (current.kind === 'entity') {
      const sketch = findSketch(doc, current.sketchId);
      const matches = sketch ? detectProfiles(sketch.entities).filter((profile) => profile.entityIds.includes(current.entityId)) : [];
      if (matches.length === 1) return { sketchId: current.sketchId, entityIds: matches[0].entityIds };
      setFlash('That shape is not part of one closed profile yet.');
      return null;
    }
    const sketchId = selection.kind === 'sketch' ? selection.id : activeSketchId;
    if (!sketchId) {
      setFlash('Draw a closed shape first. A rectangle or a circle is enough.');
      return null;
    }
    const sketch = findSketch(doc, sketchId);
    const profiles = sketch ? detectProfiles(sketch.entities) : [];
    if (profiles.length === 1) return { sketchId, entityIds: profiles[0].entityIds };
    if (profiles.length === 0) {
      setFlash('Nothing closed to extrude yet. Finish a rectangle, circle, or closed polyline.');
      return null;
    }
    setFlash('This sketch has several closed shapes. Click the one you want, then Extrude.');
    return null;
  }

  function updateGhost(): void {
    if (!extrudeTarget || shell.extrudeDialog.hidden) {
      viewer.setGhost(null);
      return;
    }
    const depth = Number(shell.extrudeDepth.value);
    const sketch = findSketch(doc, extrudeTarget.sketchId);
    if (!sketch || !Number.isFinite(depth) || depth === 0) {
      viewer.setGhost(null);
      return;
    }
    const profile = detectProfiles(sketch.entities).find((item) => sameEntityIds(item.entityIds, extrudeTarget?.entityIds ?? []));
    viewer.setGhost(profile ? meshKernel.extrude(profile, PLANES[sketch.plane], depth) : null);
  }

  function closeExtrude(): void {
    shell.extrudeDialog.hidden = true;
    extrudeTarget = null;
    viewer.setGhost(null);
    refresh();
  }

  function confirmExtrude(): void {
    if (!extrudeTarget) return;
    const depth = Number(shell.extrudeDepth.value);
    if (!Number.isFinite(depth) || depth === 0) {
      setFlash('Type a depth in millimetres. It cannot be zero.');
      return;
    }
    const target = extrudeTarget;
    let id = '';
    let name = 'Extrusion';
    changeDocument((draft) => {
      const created = createExtrusion(draft, target.sketchId, target.entityIds, depth);
      id = created?.id ?? '';
      name = created?.name ?? name;
    });
    closeExtrude();
    selection = { kind: 'extrusion', id };
    if (activeSketchId) {
      activeSketchId = null;
      tool = 'select';
      session.setTool('select');
      cursorSketch = null;
      viewer.leaveSketch();
      viewer.setPreview(null, null);
    }
    refresh();
    viewer.fit();
    setFlash(`${name} is ${formatMm(depth)} mm deep. Left-drag orbits, right-drag pans, scroll zooms.`);
  }

  function setTool(next: DrawTool): void {
    if (isDrawTool(next) && !activeSketchId) {
      toolAfterSketch = next;
      openPlanePicker();
      return;
    }
    tool = next;
    session.setTool(next);
    clearDimensionInputs();
    flash = null;
    refresh();
    refreshPreview();
  }

  function selectInSketch(point: Vec2, sketch: Sketch): void {
    const tolerance = viewer.pixelsToWorld(8);
    let bestId: string | null = null;
    let bestDistance = tolerance;
    for (const entity of sketch.entities) {
      const distance = distanceToEntity(point, entity);
      if (distance <= bestDistance) {
        bestDistance = distance;
        bestId = entity.id;
      }
    }
    if (bestId) {
      selection = { kind: 'entity', sketchId: sketch.id, entityId: bestId };
      refresh();
      return;
    }
    for (const profile of detectProfiles(sketch.entities)) {
      const inside =
        profile.kind === 'circle'
          ? dist2(point, profile.center) <= profile.radius
          : pointInPolygon(point, profile.points);
      if (!inside) continue;
      selection = { kind: 'profile', sketchId: sketch.id, entityIds: profile.entityIds };
      refresh();
      setFlash('Closed profile selected. Click Extrude.');
      return;
    }
    selection = { kind: 'sketch', id: sketch.id };
    refresh();
  }

  function selectIn3D(ndc: NdcPoint): void {
    const solid = viewer.pickSolid(ndc);
    if (solid) {
      selection = { kind: 'extrusion', id: solid.extrusionId };
      refresh();
      return;
    }
    const segment = viewer.pickClosestSegment(ndc, sketchSegments(doc), 8);
    if (segment) {
      selection = { kind: 'entity', sketchId: segment.sketchId, entityId: segment.entityId };
      refresh();
      return;
    }
    selection = { kind: 'none' };
    refresh();
  }

  function measureAt(ndc: NdcPoint): void {
    const snapped = viewer.snapWorldPoint(ndc, measureSnapPoints(doc), 14);
    if (snapped) {
      pushMeasure(snapped);
      return;
    }
    const hit = viewer.pickSolid(ndc);
    if (hit) {
      pushMeasure(hit.point);
      return;
    }
    const sketch = activeSketch();
    const point = viewer.intersectPlane(ndc, sketch ? sketch.plane : 'xy');
    if (point) pushMeasure(point);
  }

  function pushMeasure(point: Vec3): void {
    if (measurePoints.length >= 2) measurePoints = [];
    measurePoints.push(point);
    viewer.setMeasure(measurePoints[0] ?? null, measurePoints[1] ?? null);
    if (measurePoints.length === 2) {
      setFlash(`Distance ${formatMm(dist3(measurePoints[0], measurePoints[1]))} mm.`);
    } else {
      setFlash('Pick the second point.');
    }
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || event.target !== viewer.canvas) return;
    flash = null;
    updateStatus();
    gesture = { x: event.clientX, y: event.clientY, moved: false, startedDraft: false };
    if (!activeSketchId || !isDrawTool(tool) || tool === 'polyline' || session.hasDraft) return;
    const point = pointFromEvent(event);
    if (!point) return;
    session.click(point, event.shiftKey, viewer.pixelsToWorld(14));
    gesture.startedDraft = session.hasDraft;
    refreshPreview();
    writeLiveSizes();
  }

  function onPointerMove(event: PointerEvent): void {
    if (gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 4) gesture.moved = true;
    shiftDown = event.shiftKey;
    const ndc = ndcFromEvent(event);
    if (!shell.planePicker.hidden) {
      const hover = viewer.pickPlane(ndc);
      if (hover !== planeHover) {
        planeHover = hover;
        viewer.setHoveredPlane(hover);
      }
    }
    const sketch = activeSketch();
    if (sketch && overCanvas(event)) {
      const local = snappedSketchPoint(ndc, sketch);
      cursorSketch = local;
      if (local) updateCoords(toWorld(PLANES[sketch.plane], local), local);
      refreshPreview();
      writeLiveSizes();
      return;
    }
    if (overCanvas(event)) {
      cursorSketch = null;
      updateCoords(viewer.intersectPlane(ndc, 'xy'), null);
    }
  }

  function onPointerUp(event: PointerEvent): void {
    if (event.button !== 0 || !gesture) return;
    const moved = gesture.moved;
    const startedDraft = gesture.startedDraft;
    gesture = null;
    if (startedDraft && moved) {
      const point = pointFromEvent(event);
      if (!point) return;
      const entity = session.click(point, event.shiftKey, viewer.pixelsToWorld(14));
      if (entity) commitEntity(entity);
      else refreshPreview();
      return;
    }
    // The first click only plants the start point. A second click finishes it.
    if (startedDraft) {
      refreshPreview();
      writeLiveSizes();
      return;
    }
    if (!moved) handleStationaryClick(event);
  }

  function handleStationaryClick(event: PointerEvent): void {
    const ndc = ndcFromEvent(event);
    if (!shell.planePicker.hidden) {
      const plane = viewer.pickPlane(ndc);
      if (plane) beginSketch(plane);
      return;
    }
    if (!shell.extrudeDialog.hidden) return;
    if (tool === 'measure') {
      measureAt(ndc);
      return;
    }
    if (!activeSketchId) {
      if (isDrawTool(tool)) {
        toolAfterSketch = tool;
        openPlanePicker();
        return;
      }
      selectIn3D(ndc);
      return;
    }
    const sketch = activeSketch();
    const local = sketch ? snappedSketchPoint(ndc, sketch) : null;
    if (!sketch || !local) return;
    if (tool === 'select') {
      selectInSketch(local, sketch);
      return;
    }
    if (!isDrawTool(tool)) return;
    const entity = session.click(local, event.shiftKey, viewer.pixelsToWorld(14));
    if (entity) commitEntity(entity);
    else {
      refreshPreview();
      writeLiveSizes();
    }
  }

  function pointFromEvent(event: PointerEvent): Vec2 | null {
    const sketch = activeSketch();
    if (!sketch) return null;
    return snappedSketchPoint(ndcFromEvent(event), sketch);
  }

  function snappedSketchPoint(ndc: NdcPoint, sketch: Sketch): Vec2 | null {
    const world = viewer.intersectPlane(ndc, sketch.plane);
    if (!world) return null;
    const local = toSketch(PLANES[sketch.plane], world);
    const targets = [...sketch.entities.flatMap(entitySnapPoints), ...session.snapTargets()];
    const limit = viewer.pixelsToWorld(12);
    let best: Vec2 | null = null;
    let bestDistance = limit;
    for (const target of targets) {
      const distance = dist2(local, target);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = target;
      }
    }
    if (best) return copy2(best);
    return snapEnabled ? snapPoint(local, snapStep) : local;
  }

  function ndcFromEvent(event: PointerEvent): NdcPoint {
    const rect = viewer.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
    };
  }

  function overCanvas(event: PointerEvent): boolean {
    const rect = viewer.canvas.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  }

  function updateCoords(world: Vec3 | null, sketchPoint: Vec2 | null): void {
    if (!world) {
      shell.coords.textContent = 'X —   Y —   Z — mm';
      return;
    }
    const base = `X ${formatMm(world.x)}   Y ${formatMm(world.y)}   Z ${formatMm(world.z)} mm`;
    shell.coords.textContent = sketchPoint ? `${base}    sketch ${formatMm(sketchPoint.x)}, ${formatMm(sketchPoint.y)}` : base;
  }

  function refreshPreview(): void {
    const sketch = activeSketch();
    if (!sketch) {
      viewer.setPreview(null, null);
      return;
    }
    viewer.setPreview(session.preview(cursorSketch, shiftDown) ?? typedOriginPreview(), sketch.plane);
  }

  function typedOriginPreview(): PreviewShape | null {
    if (session.hasDraft) return null;
    const typed = readTyped();
    if (tool === 'rectangle' && isNonZero(typed.width) && isNonZero(typed.height)) {
      return { kind: 'rectangle', corner: { x: 0, y: 0 }, width: typed.width as number, height: typed.height as number };
    }
    if (tool === 'circle' && typed.radius !== undefined && typed.radius > 0) {
      return { kind: 'circle', center: { x: 0, y: 0 }, radius: typed.radius };
    }
    if (tool === 'line' && typed.length !== undefined && typed.length > 0) {
      return { kind: 'line', a: { x: 0, y: 0 }, b: { x: typed.length, y: 0 } };
    }
    return null;
  }

  function writeLiveSizes(): void {
    const sizes = session.liveSizes(cursorSketch, shiftDown);
    setLive('length', sizes?.length);
    setLive('width', sizes?.width);
    setLive('height', sizes?.height);
    setLive('radius', sizes?.radius);
  }

  function setLive(name: keyof typeof dimensionInputs, value: number | undefined): void {
    const input = dimensionInputs[name];
    if (document.activeElement === input || input.dataset.edited === '1') return;
    const next = value === undefined || !Number.isFinite(value) ? '' : formatMm(value);
    if (input.value !== next) input.value = next;
  }

  function readTyped(): TypedSizes {
    return {
      length: readNumber(dimensionInputs.length),
      width: readNumber(dimensionInputs.width),
      height: readNumber(dimensionInputs.height),
      radius: readNumber(dimensionInputs.radius),
    };
  }

  function clearDimensionInputs(): void {
    for (const input of Object.values(dimensionInputs)) {
      input.value = '';
      delete input.dataset.edited;
    }
  }

  function applyDimensions(): void {
    if (!activeSketchId) {
      setFlash('Start a sketch before drawing.');
      return;
    }
    const entity = session.applyTyped(readTyped(), cursorSketch);
    if (!entity) {
      setFlash('Enter a size first. A rectangle needs both a width and a height.');
      return;
    }
    commitEntity(entity);
  }

  function undo(): void {
    const previous = history.undo(doc);
    if (!previous) return;
    selectionFuture.push(structuredClone(selection));
    const prior = selectionPast.pop();
    doc = previous;
    generation += 1;
    if (prior) selection = prior;
    reconcileAfterHistory();
    refresh();
    refreshPreview();
    setFlash('Undid the last change.');
  }

  function redo(): void {
    const next = history.redo(doc);
    if (!next) return;
    selectionPast.push(structuredClone(selection));
    const future = selectionFuture.pop();
    doc = next;
    generation += 1;
    if (future) selection = future;
    reconcileAfterHistory();
    refresh();
    refreshPreview();
    setFlash('Redid the change.');
  }

  function reconcileAfterHistory(): void {
    if (activeSketchId && !findSketch(doc, activeSketchId)) {
      activeSketchId = null;
      tool = 'select';
      session.setTool('select');
      viewer.leaveSketch();
      viewer.setPreview(null, null);
    }
    if (!selectionStillValid()) selection = { kind: 'none' };
    closeExtrude();
  }

  function newProject(): void {
    if ((doc.sketches.length > 0 || doc.extrusions.length > 0) && !window.confirm('Start a new project? You can still undo this.')) {
      return;
    }
    rememberSelection();
    history.push(doc);
    doc = createEmptyDocument();
    generation += 1;
    const wasSketching = activeSketchId !== null;
    activeSketchId = null;
    selection = { kind: 'none' };
    tool = 'select';
    session.setTool('select');
    measurePoints = [];
    viewer.setMeasure(null, null);
    if (wasSketching) viewer.leaveSketch();
    closeExtrude();
    closePlanePicker();
    refresh();
    viewer.fit();
    setFlash('New project.');
  }

  function saveProject(): void {
    downloadBlob('fieldline-project.json', new Blob([serializeProject(doc)], { type: 'application/json' }));
    setFlash('Saved fieldline-project.json to your downloads folder.');
  }

  async function openProject(file: File): Promise<void> {
    try {
      const loaded = parseProject(await file.text());
      rememberSelection();
      history.push(doc);
      doc = loaded;
      generation += 1;
      const wasSketching = activeSketchId !== null;
      activeSketchId = null;
      selection = { kind: 'none' };
      tool = 'select';
      session.setTool('select');
      measurePoints = [];
      viewer.setMeasure(null, null);
      if (wasSketching) viewer.leaveSketch();
      closeExtrude();
      closePlanePicker();
      refresh();
      viewer.fit();
      setFlash(`Opened ${file.name}.`);
    } catch (error) {
      setFlash(error instanceof Error ? error.message : 'Could not open that file.');
    }
  }

  function exportStl(ids: string[]): void {
    const chosen = doc.extrusions.filter((extrusion) => ids.includes(extrusion.id));
    const meshes = [];
    for (const extrusion of chosen) {
      const mesh = solidMeshFor(doc, extrusion);
      if (mesh) meshes.push({ name: extrusion.name, positions: mesh.positions });
    }
    if (meshes.length === 0) {
      setFlash('There is no solid to export yet. Extrude a closed profile first.');
      return;
    }
    const filename = meshes.length === 1 ? `${fileSlug(meshes[0].name)}.stl` : 'fieldline-parts.stl';
    downloadBlob(filename, new Blob([meshToStlBinary(meshes)], { type: 'model/stl' }));
    setFlash(`Downloaded ${filename}.`);
  }

  function onAction(action: ToolName): void {
    if (action === 'undo') return undo();
    if (action === 'redo') return redo();
    if (action === 'select') return setTool('select');
    if (action === 'sketch') {
      toolAfterSketch = null;
      openPlanePicker();
      return;
    }
    if (action === 'line') return setTool('line');
    if (action === 'polyline') return setTool('polyline');
    if (action === 'rectangle') return setTool('rectangle');
    if (action === 'circle') return setTool('circle');
    if (action === 'extrude') return requestExtrude();
    if (action === 'measure') return setTool('measure');
    if (action === 'fit') {
      viewer.fit();
      return;
    }
    if (action === 'front' || action === 'top' || action === 'right' || action === 'iso') {
      if (!viewer.setView(action)) setFlash('Finish the sketch before changing the 3D view. Fit still works.');
      return;
    }
    if (action === 'new') return newProject();
    if (action === 'open') {
      shell.fileInput.click();
      return;
    }
    if (action === 'save') return saveProject();
    if (action === 'stl') return exportStl(doc.extrusions.map((extrusion) => extrusion.id));
    if (action === 'finish') finishSketch();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Shift') {
      shiftDown = true;
      refreshPreview();
    }
    const command = event.ctrlKey || event.metaKey;
    if (command && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      saveProject();
      return;
    }
    if (command && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      shell.fileInput.click();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onEscape();
      return;
    }
    if (isTypingTarget(event.target)) return;
    if (command && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (command && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (!shell.planePicker.hidden || !shell.extrudeDialog.hidden) return;
    const key = event.key.toLowerCase();
    if (key === 'v') setTool('select');
    else if (key === 'l') setTool('line');
    else if (key === 'p') setTool('polyline');
    else if (key === 'r') setTool('rectangle');
    else if (key === 'c') setTool('circle');
    else if (key === 'm') setTool('measure');
    else if (key === 'e') requestExtrude();
    else if (key === 'n') {
      toolAfterSketch = null;
      openPlanePicker();
    } else if (key === 'f') viewer.fit();
    else if (key === '1') onAction('front');
    else if (key === '2') onAction('top');
    else if (key === '3') onAction('right');
    else if (key === '4') onAction('iso');
    else if (key === 'f2') {
      shell.properties.querySelector<HTMLInputElement>('[data-role="feature-name"]')?.focus();
    } else if (key === 'enter') {
      if (tool !== 'polyline') return;
      const entity = session.finishOpen();
      if (entity) commitEntity(entity);
      else setFlash('A polyline needs at least two points.');
    } else if (key === 'backspace') {
      event.preventDefault();
      if (session.backspace()) {
        refreshPreview();
        setFlash('Removed the last polyline point.');
      }
    } else if (key === 'delete') {
      deleteSelection(selection);
    }
  }

  function onEscape(): void {
    if (!shell.extrudeDialog.hidden) {
      closeExtrude();
      return;
    }
    if (!shell.planePicker.hidden) {
      toolAfterSketch = null;
      closePlanePicker();
      refresh();
      return;
    }
    if (session.hasDraft) {
      session.cancel();
      refreshPreview();
      setFlash('Cancelled the shape in progress.');
      return;
    }
    if (measurePoints.length > 0) {
      measurePoints = [];
      viewer.setMeasure(null, null);
      setFlash('Cleared the measurement.');
      return;
    }
    if (tool !== 'select') {
      setTool('select');
      return;
    }
    if (selection.kind !== 'none') {
      selection = { kind: 'none' };
      refresh();
      return;
    }
    if (activeSketchId) setFlash('Click Finish sketch when you are done drawing.');
  }

  for (const input of Object.values(dimensionInputs)) {
    input.addEventListener('input', () => {
      input.dataset.edited = '1';
      refreshPreview();
    });
  }
  shell.dimensionBar.addEventListener('submit', (event) => {
    event.preventDefault();
    applyDimensions();
  });
  shell.extrudeDialog.addEventListener('submit', (event) => {
    event.preventDefault();
    confirmExtrude();
  });
  shell.extrudeDialog.addEventListener('click', (event) => {
    if (event.target === shell.extrudeDialog) closeExtrude();
  });
  shell.extrudeDepth.addEventListener('input', () => updateGhost());
  document.getElementById('extrude-flip')?.addEventListener('click', () => {
    const depth = Number(shell.extrudeDepth.value);
    if (!Number.isFinite(depth)) return;
    shell.extrudeDepth.value = String(-depth);
    updateGhost();
  });
  document.getElementById('extrude-cancel')?.addEventListener('click', () => closeExtrude());
  shell.planePicker.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target === shell.planePicker || target.id === 'plane-cancel') {
      toolAfterSketch = null;
      closePlanePicker();
      refresh();
      return;
    }
    const choice = target.closest<HTMLElement>('[data-plane]');
    const plane = choice?.dataset.plane;
    if (plane === 'xy' || plane === 'yz' || plane === 'xz') beginSketch(plane);
  });
  shell.snapToggle.addEventListener('change', () => {
    snapEnabled = shell.snapToggle.checked;
    refresh();
  });
  shell.snapStep.addEventListener('change', () => {
    snapStep = Number(shell.snapStep.value);
    refresh();
  });
  shell.fileInput.addEventListener('change', () => {
    const file = shell.fileInput.files?.[0];
    shell.fileInput.value = '';
    if (file) void openProject(file);
  });
  for (const [name, button] of Object.entries(shell.buttons) as [ToolName, HTMLButtonElement][]) {
    button.addEventListener('click', () => onAction(name));
  }
  viewer.canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', (event) => {
    if (event.key !== 'Shift') return;
    shiftDown = false;
    refreshPreview();
  });

  refresh();
  // Fit after the first layout, so the viewport has a real width and height.
  requestAnimationFrame(() => viewer.fit());
}

function selectionKey(selection: Selection): string {
  switch (selection.kind) {
    case 'none':
      return 'none';
    case 'sketch':
      return `sketch:${selection.id}`;
    case 'extrusion':
      return `extrusion:${selection.id}`;
    case 'entity':
      return `entity:${selection.sketchId}:${selection.entityId}`;
    case 'profile':
      return `profile:${selection.sketchId}:${[...selection.entityIds].sort().join(',')}`;
    default:
      return 'none';
  }
}

function isDrawTool(tool: DrawTool): boolean {
  return tool === 'line' || tool === 'polyline' || tool === 'rectangle' || tool === 'circle';
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

function readNumber(input: HTMLInputElement): number | undefined {
  if (input.value.trim() === '') return undefined;
  const value = Number(input.value);
  return Number.isFinite(value) ? value : undefined;
}

function isNonZero(value: number | undefined): boolean {
  return value !== undefined && Number.isFinite(value) && Math.abs(value) > 1e-6;
}
