/**
 * The 3D view. This is the only file that talks to Three.js.
 *
 * It does not decide what a sketch means. The app hands it the
 * document, and this file draws it: grid, planes, sketch lines,
 * and solids. Orbit, pan, and zoom live here too.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MOUSE } from 'three';
import { tessellateCircle } from '../geometry/mesh';
import { PLANES, type Plane, type PlaneId } from '../geometry/planes';
import { toWorld } from '../geometry/planes';
import { rectangleCorners, sameEntityIds, detectProfiles } from '../geometry/profiles';
import { triangulatePolygon } from '../geometry/polygon';
import { distanceFromRayToSegment } from '../geometry/ray';
import { formatMm } from '../format';
import { solidMeshFor } from '../solids';
import type { SketchSegment } from '../sketch/segments';
import type {
  CadDocument,
  PreviewShape,
  Selection,
  Sketch,
  SketchEntity,
  TriangleMesh,
  Vec2,
  Vec3,
} from '../types';

export type NdcPoint = { x: number; y: number };
export type StandardView = 'front' | 'top' | 'right' | 'iso';

export type ViewState = {
  doc: CadDocument;
  activeSketchId: string | null;
  selection: Selection;
  /** Millimetres between sketch-grid lines. */
  gridStep: number;
  planesEmphasized: boolean;
  hoveredPlane: PlaneId | null;
};

type SharedMaterials = {
  solid: THREE.MeshStandardMaterial;
  selected: THREE.MeshStandardMaterial;
  editing: THREE.MeshStandardMaterial;
  editingSelected: THREE.MeshStandardMaterial;
  edge: THREE.LineBasicMaterial;
  edgeSelected: THREE.LineBasicMaterial;
  fill: THREE.MeshBasicMaterial;
  fillSelected: THREE.MeshBasicMaterial;
  fillActive: THREE.MeshBasicMaterial;
  fillActiveSelected: THREE.MeshBasicMaterial;
  ghost: THREE.MeshStandardMaterial;
  ghostEdge: THREE.LineBasicMaterial;
  preview: THREE.LineDashedMaterial;
};

export class Viewer {
  readonly canvas: HTMLCanvasElement;

  private readonly host: HTMLElement;
  private readonly measureLabel: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.5, 8000);
  private readonly ortho = new THREE.OrthographicCamera(-100, 100, 110, -110, 0.1, 8000);
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly materials: SharedMaterials;
  private readonly worldGrid: THREE.Group;
  private readonly sketchGrid = new THREE.Group();
  private readonly sketchGroup = new THREE.Group();
  private readonly solidGroup = new THREE.Group();
  private readonly previewGroup = new THREE.Group();
  private readonly ghostGroup = new THREE.Group();
  private readonly measureGroup = new THREE.Group();
  private readonly planeMeshes: THREE.Mesh[] = [];
  private solidMeshes: THREE.Mesh[] = [];
  private measureMarkers: THREE.Mesh[] = [];
  private measureA: THREE.Vector3 | null = null;
  private measureB: THREE.Vector3 | null = null;
  private mode: '3d' | 'sketch' = '3d';
  private sketchPlane: PlaneId | null = null;
  private hoveredPlane: PlaneId | null = null;
  private planesEmphasized = false;
  private resizeObserver: ResizeObserver;

  constructor(host: HTMLElement, measureLabel: HTMLElement) {
    this.host = host;
    this.measureLabel = measureLabel;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0xd5dee5, 1);
    this.canvas = this.renderer.domElement;
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.touchAction = 'none';
    host.append(this.canvas);

    this.scene.background = new THREE.Color(0xd5dee5);
    this.materials = createMaterials();
    this.worldGrid = buildGrid(PLANES.xy, 10, 200, 0);
    this.scene.add(this.worldGrid);
    this.scene.add(buildAxes(110));
    this.scene.add(buildGroundShadow());
    this.scene.add(this.sketchGrid, this.sketchGroup, this.solidGroup, this.ghostGroup, this.previewGroup, this.measureGroup);
    this.addLights();
    this.addPlanes();

    this.camera.up.set(0, 0, 1);
    this.camera.position.set(170, -160, 120);
    this.ortho.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 4000;
    this.controls.zoomToCursor = true;
    this.controls.rotateSpeed = 0.5;
    this.controls.zoomSpeed = 0.7;
    this.controls.panSpeed = 0.8;
    this.controls.mouseButtons = {
      LEFT: MOUSE.ROTATE,
      MIDDLE: MOUSE.PAN,
      RIGHT: MOUSE.PAN,
    };
    this.controls.update();

    // In a sketch, the left button draws. Stop the orbit control from
    // also grabbing that button. Right-drag still pans.
    this.canvas.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button === 0 && this.mode === 'sketch') this.controls.enabled = false;
      },
      true,
    );
    window.addEventListener('pointerup', () => {
      this.controls.enabled = true;
    });
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    requestAnimationFrame(this.animate);
  }

  /** How many millimetres `pixels` covers at the current zoom. */
  pixelsToWorld(pixels: number): number {
    const height = Math.max(this.canvas.clientHeight, 1);
    if (this.mode === 'sketch') {
      const worldHeight = (this.ortho.top - this.ortho.bottom) / Math.max(this.ortho.zoom, 1e-6);
      return (pixels / height) * worldHeight;
    }
    const distance = Math.max(this.camera.position.distanceTo(this.controls.target), 1);
    const worldHeight = 2 * Math.tan((this.camera.fov * Math.PI) / 360) * distance;
    return (pixels / height) * worldHeight;
  }

  intersectPlane(ndc: NdcPoint, planeId: PlaneId): Vec3 | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.activeCamera);
    const plane = PLANES[planeId];
    const target = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(plane.normal.x, plane.normal.y, plane.normal.z), 0),
      target,
    );
    if (!hit) return null;
    return { x: target.x, y: target.y, z: target.z };
  }

  pickPlane(ndc: NdcPoint): PlaneId | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.activeCamera);
    const hits = this.raycaster.intersectObjects(this.planeMeshes, false);
    if (hits.length === 0) return null;
    const id = hits[0].object.userData.planeId;
    return id === 'xy' || id === 'yz' || id === 'xz' ? id : null;
  }

  pickSolid(ndc: NdcPoint): { extrusionId: string; point: Vec3 } | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.activeCamera);
    const hits = this.raycaster.intersectObjects(this.solidMeshes, false);
    if (hits.length === 0) return null;
    const hit = hits[0];
    const extrusionId = hit.object.userData.extrusionId;
    if (typeof extrusionId !== 'string') return null;
    return {
      extrusionId,
      point: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
    };
  }

  pickClosestSegment(ndc: NdcPoint, segments: SketchSegment[], pixelRadius: number): SketchSegment | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.activeCamera);
    const origin = this.raycaster.ray.origin;
    const direction = this.raycaster.ray.direction;
    const limit = this.pixelsToWorld(pixelRadius);
    let best: SketchSegment | null = null;
    let bestDistance = limit;
    for (const segment of segments) {
      const distance = distanceFromRayToSegment(
        { x: origin.x, y: origin.y, z: origin.z },
        { x: direction.x, y: direction.y, z: direction.z },
        segment.a,
        segment.b,
      );
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = segment;
      }
    }
    return best;
  }

  /** The snap point whose screen position is closest to the cursor, if it is close enough. */
  snapWorldPoint(ndc: NdcPoint, points: Vec3[], pixelRadius: number): Vec3 | null {
    const width = Math.max(this.canvas.clientWidth, 1);
    const height = Math.max(this.canvas.clientHeight, 1);
    const mouseX = (ndc.x * 0.5 + 0.5) * width;
    const mouseY = (-ndc.y * 0.5 + 0.5) * height;
    let best: Vec3 | null = null;
    let bestDistance = pixelRadius;
    const vector = new THREE.Vector3();
    for (const point of points) {
      vector.set(point.x, point.y, point.z).project(this.activeCamera);
      if (vector.z > 1) continue;
      const x = (vector.x * 0.5 + 0.5) * width;
      const y = (-vector.y * 0.5 + 0.5) * height;
      const distance = Math.hypot(x - mouseX, y - mouseY);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = point;
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z } : null;
  }

  sync(state: ViewState): void {
    this.hoveredPlane = state.hoveredPlane;
    this.planesEmphasized = state.planesEmphasized;
    this.updatePlaneMaterials();
    this.worldGrid.visible = this.mode !== 'sketch';
    this.rebuildSketches(state);
    this.rebuildSolids(state);
  }

  setHoveredPlane(planeId: PlaneId | null): void {
    this.hoveredPlane = planeId;
    this.updatePlaneMaterials();
  }

  setPlanesEmphasized(emphasized: boolean): void {
    this.planesEmphasized = emphasized;
    this.updatePlaneMaterials();
  }

  setPreview(shape: PreviewShape | null, planeId: PlaneId | null): void {
    clearGroup(this.previewGroup);
    if (!shape || !planeId) return;
    const plane = PLANES[planeId];
    const material = this.materials.preview.clone();
    material.userData.shared = false;
    material.depthTest = false;
    const line = buildPreviewLine(shape, plane, material);
    if (!line) {
      material.dispose();
      return;
    }
    line.computeLineDistances();
    line.renderOrder = 20;
    line.raycast = () => undefined;
    this.previewGroup.add(line);
  }

  setGhost(mesh: TriangleMesh | null): void {
    clearGroup(this.ghostGroup);
    if (!mesh || mesh.positions.length === 0) return;
    const object = meshToObject(mesh, this.materials.ghost, this.materials.ghostEdge);
    object.traverse((child) => {
      child.raycast = () => undefined;
    });
    this.ghostGroup.add(object);
  }

  setMeasure(a: Vec3 | null, b: Vec3 | null): void {
    clearGroup(this.measureGroup);
    this.measureMarkers = [];
    this.measureA = a ? new THREE.Vector3(a.x, a.y, a.z) : null;
    this.measureB = b ? new THREE.Vector3(b.x, b.y, b.z) : null;
    const material = new THREE.MeshBasicMaterial({ color: 0xd4652f, depthTest: false });
    material.userData.shared = false;
    const addMarker = (point: THREE.Vector3) => {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), material);
      marker.position.copy(point);
      marker.renderOrder = 30;
      marker.raycast = () => undefined;
      this.measureGroup.add(marker);
      this.measureMarkers.push(marker);
    };
    if (this.measureA) addMarker(this.measureA);
    if (this.measureB) addMarker(this.measureB);
    if (this.measureA && this.measureB) {
      const geometry = new THREE.BufferGeometry().setFromPoints([this.measureA, this.measureB]);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xd4652f, depthTest: false }));
      line.renderOrder = 30;
      line.raycast = () => undefined;
      this.measureGroup.add(line);
      const distance = this.measureA.distanceTo(this.measureB);
      this.measureLabel.textContent = `${formatMm(distance)} mm`;
    } else {
      this.measureLabel.hidden = true;
    }
  }

  enterSketch(planeId: PlaneId): void {
    this.mode = 'sketch';
    this.sketchPlane = planeId;
    const plane = PLANES[planeId];
    this.controls.target.set(0, 0, 0);
    this.ortho.up.set(plane.v.x, plane.v.y, plane.v.z);
    this.ortho.position.set(plane.normal.x * 700, plane.normal.y * 700, plane.normal.z * 700);
    this.ortho.lookAt(0, 0, 0);
    this.controls.object = this.ortho;
    this.controls.enableRotate = false;
    this.setOrthoViewHeight(240);
    this.worldGrid.visible = false;
    this.controls.update();
  }

  leaveSketch(): void {
    const target = this.controls.target.clone();
    const look = new THREE.Vector3();
    this.ortho.getWorldDirection(look);
    let distance = this.camera.position.distanceTo(target);
    if (distance < 40) distance = 320;
    this.camera.up.set(0, 0, 1);
    const position = target.clone().addScaledVector(look, -distance);
    // Looking straight down the Z axis breaks a Z-up orbit, so tilt a little.
    if (Math.abs(look.z) > 0.95) {
      position.set(target.x + distance * 0.45, target.y - distance * 0.45, target.z + distance * 0.7);
    }
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    this.controls.target.copy(target);
    this.controls.object = this.camera;
    this.controls.enableRotate = true;
    this.mode = '3d';
    this.sketchPlane = null;
    this.worldGrid.visible = true;
    this.controls.update();
  }

  setView(view: StandardView): boolean {
    if (this.mode === 'sketch') return false;
    const target = this.controls.target.clone();
    const distance = Math.max(this.camera.position.distanceTo(target), 80);
    const direction = new THREE.Vector3();
    if (view === 'front') direction.set(0, -1, 0);
    else if (view === 'right') direction.set(1, 0, 0);
    else if (view === 'top') direction.set(0, -0.08, 1).normalize();
    else direction.set(1, -1, 0.82).normalize();
    this.camera.up.set(0, 0, 1);
    this.camera.position.copy(target).addScaledVector(direction, distance);
    this.camera.lookAt(target);
    this.controls.object = this.camera;
    this.controls.enableRotate = true;
    this.controls.update();
    return true;
  }

  fit(): void {
    const box = new THREE.Box3();
    expandByGroup(this.solidGroup, box);
    expandByGroup(this.sketchGroup, box);
    if (box.isEmpty()) {
      box.set(new THREE.Vector3(-50, -50, 0), new THREE.Vector3(50, 50, 40));
    }
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 20);
    this.controls.target.copy(center);

    if (this.mode === 'sketch' && this.sketchPlane) {
      const plane = PLANES[this.sketchPlane];
      this.ortho.up.set(plane.v.x, plane.v.y, plane.v.z);
      this.ortho.position.set(
        center.x + plane.normal.x * 800,
        center.y + plane.normal.y * 800,
        center.z + plane.normal.z * 800,
      );
      this.ortho.lookAt(center);
      this.setOrthoViewHeight(radius * 2.8);
      this.controls.update();
      return;
    }

    const direction = this.camera.position.clone().sub(center);
    if (direction.lengthSq() < 1) direction.set(1, -1, 0.8);
    direction.normalize();
    const halfFov = (this.camera.fov * Math.PI) / 360;
    const distance = (radius / Math.sin(halfFov)) * 1.25;
    this.camera.up.set(0, 0, 1);
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.camera.lookAt(center);
    this.controls.update();
  }

  private get activeCamera(): THREE.Camera {
    return this.mode === 'sketch' ? this.ortho : this.camera;
  }

  private resize(): void {
    const width = Math.max(this.host.clientWidth, 1);
    const height = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const aspect = width / height;
    const half = Math.max(Math.abs(this.ortho.top), 1);
    this.ortho.left = -half * aspect;
    this.ortho.right = half * aspect;
    this.ortho.updateProjectionMatrix();
  }

  private setOrthoViewHeight(viewHeight: number): void {
    const half = viewHeight / 2;
    const aspect = Math.max(this.host.clientWidth, 1) / Math.max(this.host.clientHeight, 1);
    this.ortho.zoom = 1;
    this.ortho.top = half;
    this.ortho.bottom = -half;
    this.ortho.left = -half * aspect;
    this.ortho.right = half * aspect;
    this.ortho.updateProjectionMatrix();
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    this.controls.update();
    this.updateMeasureLabel();
    this.renderer.render(this.scene, this.activeCamera);
  };

  private updateMeasureLabel(): void {
    const distance = this.activeCamera.position.distanceTo(this.controls.target);
    const scale = Math.max(distance * 0.01, 0.8);
    for (const marker of this.measureMarkers) marker.scale.setScalar(scale);
    if (!this.measureA || !this.measureB) return;
    const midpoint = this.measureA.clone().add(this.measureB).multiplyScalar(0.5);
    const projected = midpoint.project(this.activeCamera);
    if (projected.z > 1) {
      this.measureLabel.hidden = true;
      return;
    }
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    this.measureLabel.hidden = false;
    this.measureLabel.style.left = `${(projected.x * 0.5 + 0.5) * width}px`;
    this.measureLabel.style.top = `${(-projected.y * 0.5 + 0.5) * height}px`;
  }

  private addLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xf7f4ee, 0x8aa0b0, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 1.45);
    key.position.set(150, -170, 230);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -200;
    key.shadow.camera.right = 200;
    key.shadow.camera.top = 200;
    key.shadow.camera.bottom = -200;
    key.shadow.camera.near = 20;
    key.shadow.camera.far = 800;
    key.shadow.bias = -0.0004;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xd7e6ff, 0.45);
    fill.position.set(-180, 90, 70);
    this.scene.add(fill);
  }

  private addPlanes(): void {
    const colors: Record<PlaneId, number> = { xy: 0x3d7ea6, yz: 0xc45c3e, xz: 0x2f8f6b };
    for (const plane of Object.values(PLANES)) {
      const material = new THREE.MeshBasicMaterial({
        color: colors[plane.id],
        transparent: true,
        opacity: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      material.userData.shared = true;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), material);
      mesh.quaternion.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(
          new THREE.Vector3(plane.u.x, plane.u.y, plane.u.z),
          new THREE.Vector3(plane.v.x, plane.v.y, plane.v.z),
          new THREE.Vector3(plane.normal.x, plane.normal.y, plane.normal.z),
        ),
      );
      mesh.userData.planeId = plane.id;
      this.planeMeshes.push(mesh);
      this.scene.add(mesh);
    }
    this.updatePlaneMaterials();
  }

  private updatePlaneMaterials(): void {
    for (const mesh of this.planeMeshes) {
      const material = mesh.material as THREE.MeshBasicMaterial;
      const id = mesh.userData.planeId as PlaneId;
      const hovered = id === this.hoveredPlane;
      material.opacity = hovered ? 0.34 : this.planesEmphasized ? 0.2 : 0.08;
    }
  }

  private rebuildSketches(state: ViewState): void {
    clearGroup(this.sketchGroup);
    clearGroup(this.sketchGrid);
    if (this.mode === 'sketch' && this.sketchPlane) {
      // The grid is not part of the sketch group, so Fit frames the
      // drawing instead of the whole 400 mm grid.
      this.sketchGrid.add(buildGrid(PLANES[this.sketchPlane], state.gridStep, 200, 0.15));
    }
    for (const sketch of state.doc.sketches) {
      this.addSketch(sketch, state);
    }
  }

  private addSketch(sketch: Sketch, state: ViewState): void {
    const plane = PLANES[sketch.plane];
    const active = sketch.id === state.activeSketchId;
    const profiles = detectProfiles(sketch.entities);
    for (const profile of profiles) {
      const selected =
        state.selection.kind === 'profile' &&
        state.selection.sketchId === sketch.id &&
        sameEntityIds(state.selection.entityIds, profile.entityIds);
      const geometry = profileFillGeometry(profile, plane, active ? 0.3 : 0.15);
      if (!geometry) continue;
      const material = active
        ? selected
          ? this.materials.fillActiveSelected
          : this.materials.fillActive
        : selected
          ? this.materials.fillSelected
          : this.materials.fill;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = active ? 8 : 0;
      mesh.raycast = () => undefined;
      this.sketchGroup.add(mesh);
    }
    for (const entity of sketch.entities) {
      const selected = entityIsSelected(state.selection, sketch.id, entity.id);
      this.sketchGroup.add(entityLines(entity, plane, selected, active));
    }
  }

  private rebuildSolids(state: ViewState): void {
    clearGroup(this.solidGroup);
    this.solidMeshes = [];
    const selectedId = state.selection.kind === 'extrusion' ? state.selection.id : null;
    for (const extrusion of state.doc.extrusions) {
      const meshData = solidMeshFor(state.doc, extrusion);
      if (!meshData) continue;
      const editing = extrusion.sketchId === state.activeSketchId;
      const selected = extrusion.id === selectedId;
      const face = editing
        ? selected
          ? this.materials.editingSelected
          : this.materials.editing
        : selected
          ? this.materials.selected
          : this.materials.solid;
      const edge = selected ? this.materials.edgeSelected : this.materials.edge;
      const object = meshToObject(meshData, face, edge);
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = !editing;
          child.receiveShadow = true;
          child.userData.extrusionId = extrusion.id;
          this.solidMeshes.push(child);
        }
      });
      this.solidGroup.add(object);
    }
  }
}

function createMaterials(): SharedMaterials {
  const clay = {
    color: 0xefe4d4,
    roughness: 0.48,
    metalness: 0.05,
  };
  const solid = new THREE.MeshStandardMaterial(clay);
  const selected = new THREE.MeshStandardMaterial({
    ...clay,
    color: 0xfff3e8,
    emissive: 0xb8612e,
    emissiveIntensity: 0.38,
  });
  const editing = new THREE.MeshStandardMaterial({
    ...clay,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const editingSelected = new THREE.MeshStandardMaterial({
    color: 0xfff3e8,
    roughness: 0.48,
    metalness: 0.05,
    emissive: 0xb8612e,
    emissiveIntensity: 0.3,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const edge = new THREE.LineBasicMaterial({ color: 0x5c5348 });
  const edgeSelected = new THREE.LineBasicMaterial({ color: 0xd4652f });
  const fill = new THREE.MeshBasicMaterial({
    color: 0x2a9d6e,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fillSelected = fill.clone();
  fillSelected.color.set(0xe07a3d);
  fillSelected.opacity = 0.3;
  const fillActive = fill.clone();
  fillActive.opacity = 0.28;
  fillActive.depthTest = false;
  const fillActiveSelected = fillSelected.clone();
  fillActiveSelected.depthTest = false;
  fillActiveSelected.opacity = 0.4;
  const ghost = new THREE.MeshStandardMaterial({
    color: 0xe07a3d,
    transparent: true,
    opacity: 0.38,
    roughness: 0.45,
    metalness: 0,
    depthWrite: false,
  });
  const ghostEdge = new THREE.LineBasicMaterial({ color: 0x9a4e1c });
  const preview = new THREE.LineDashedMaterial({ color: 0xe07a3d, dashSize: 3, gapSize: 1.6 });
  for (const material of [
    solid,
    selected,
    editing,
    editingSelected,
    edge,
    edgeSelected,
    fill,
    fillSelected,
    fillActive,
    fillActiveSelected,
    ghost,
    ghostEdge,
    preview,
  ]) {
    material.userData.shared = true;
  }
  return {
    solid,
    selected,
    editing,
    editingSelected,
    edge,
    edgeSelected,
    fill,
    fillSelected,
    fillActive,
    fillActiveSelected,
    ghost,
    ghostEdge,
    preview,
  };
}

function entityIsSelected(selection: Selection, sketchId: string, entityId: string): boolean {
  if (selection.kind === 'entity') return selection.sketchId === sketchId && selection.entityId === entityId;
  if (selection.kind === 'profile') return selection.sketchId === sketchId && selection.entityIds.includes(entityId);
  return false;
}

function entityLines(entity: SketchEntity, plane: Plane, selected: boolean, active: boolean): THREE.Line {
  const color = selected ? 0xd4652f : active ? 0x1d2730 : 0x7d8b96;
  const material = new THREE.LineBasicMaterial({ color, depthTest: !active });
  const offset = active ? 0.55 : 0.2;
  let points: Vec2[] = [];
  let closed = false;
  if (entity.kind === 'line') points = [entity.a, entity.b];
  if (entity.kind === 'polyline') {
    points = entity.points;
    closed = entity.closed;
  }
  if (entity.kind === 'rectangle') {
    points = rectangleCorners(entity);
    closed = true;
  }
  if (entity.kind === 'circle') {
    points = tessellateCircle(entity.center, entity.radius);
    closed = true;
  }
  const vectors = points.map((point) => {
    const world = toWorld(plane, point, offset);
    return new THREE.Vector3(world.x, world.y, world.z);
  });
  const geometry = new THREE.BufferGeometry().setFromPoints(vectors);
  const line = closed ? new THREE.LineLoop(geometry, material) : new THREE.Line(geometry, material);
  line.renderOrder = active ? 12 : 1;
  line.raycast = () => undefined;
  return line;
}

function profileFillGeometry(profile: { kind: 'polygon'; points: Vec2[] } | { kind: 'circle'; center: Vec2; radius: number }, plane: Plane, offset: number): THREE.BufferGeometry | null {
  const positions: number[] = [];
  if (profile.kind === 'circle') {
    const center = toWorld(plane, profile.center, offset);
    const points = tessellateCircle(profile.center, profile.radius);
    for (let i = 0; i < points.length; i++) {
      const a = toWorld(plane, points[i], offset);
      const b = toWorld(plane, points[(i + 1) % points.length], offset);
      positions.push(center.x, center.y, center.z, a.x, a.y, a.z, b.x, b.y, b.z);
    }
  } else {
    const triangles = triangulatePolygon(profile.points);
    if (triangles.length === 0) return null;
    for (let i = 0; i < triangles.length; i += 3) {
      for (const index of [triangles[i], triangles[i + 1], triangles[i + 2]]) {
        const point = toWorld(plane, profile.points[index], offset);
        positions.push(point.x, point.y, point.z);
      }
    }
  }
  if (positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function buildPreviewLine(shape: PreviewShape, plane: Plane, material: THREE.LineDashedMaterial): THREE.Line | null {
  let points: Vec2[] = [];
  let closed = false;
  if (shape.kind === 'line') points = [shape.a, shape.b];
  if (shape.kind === 'polyline') {
    points = shape.points;
    closed = shape.closed && shape.points.length > 2;
  }
  if (shape.kind === 'rectangle') {
    points = rectangleCorners(shape);
    closed = true;
  }
  if (shape.kind === 'circle') {
    if (shape.radius <= 0) return null;
    points = tessellateCircle(shape.center, shape.radius);
    closed = true;
  }
  if (points.length < 2) return null;
  const vectors = points.map((point) => {
    const world = toWorld(plane, point, 0.7);
    return new THREE.Vector3(world.x, world.y, world.z);
  });
  if (closed && shape.kind === 'polyline') {
    // The preview already repeats the first point when the loop is closed.
    closed = false;
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(vectors);
  return closed ? new THREE.LineLoop(geometry, material) : new THREE.Line(geometry, material);
}

function meshToObject(
  mesh: TriangleMesh,
  face: THREE.Material,
  edge: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  group.add(new THREE.Mesh(geometry, face));
  if (mesh.edges.length > 0) {
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute('position', new THREE.BufferAttribute(mesh.edges, 3));
    const lines = new THREE.LineSegments(edgeGeometry, edge);
    lines.raycast = () => undefined;
    lines.renderOrder = 3;
    group.add(lines);
  }
  return group;
}

function buildGrid(plane: Plane, step: number, extent: number, lift: number): THREE.Group {
  const safeStep = step > 0 ? step : 10;
  const count = Math.round(extent / safeStep);
  const minor: number[] = [];
  const major: number[] = [];
  for (let i = -count; i <= count; i++) {
    const coordinate = i * safeStep;
    const isMajor = Math.abs(coordinate / 50 - Math.round(coordinate / 50)) < 1e-6;
    const bucket = isMajor ? major : minor;
    const acrossUStart = toWorld(plane, { x: coordinate, y: -extent }, lift);
    const acrossUEnd = toWorld(plane, { x: coordinate, y: extent }, lift);
    const acrossVStart = toWorld(plane, { x: -extent, y: coordinate }, lift);
    const acrossVEnd = toWorld(plane, { x: extent, y: coordinate }, lift);
    bucket.push(
      acrossUStart.x, acrossUStart.y, acrossUStart.z, acrossUEnd.x, acrossUEnd.y, acrossUEnd.z,
      acrossVStart.x, acrossVStart.y, acrossVStart.z, acrossVEnd.x, acrossVEnd.y, acrossVEnd.z,
    );
  }
  const group = new THREE.Group();
  group.add(gridLines(minor, 0xb4c2cc));
  group.add(gridLines(major, 0x7f96a3));
  return group;
}

function gridLines(positions: number[], color: number): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color }));
  lines.raycast = () => undefined;
  return lines;
}

function buildAxes(length: number): THREE.Group {
  const group = new THREE.Group();
  const axes: { dir: Vec3; color: number }[] = [
    { dir: { x: 1, y: 0, z: 0 }, color: 0xd64545 },
    { dir: { x: 0, y: 1, z: 0 }, color: 0x2f9e57 },
    { dir: { x: 0, y: 0, z: 1 }, color: 0x2c6fdb },
  ];
  for (const axis of axes) {
    const tip = new THREE.Vector3(axis.dir.x * length, axis.dir.y * length, axis.dir.z * length);
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), tip]);
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: axis.color }));
    line.raycast = () => undefined;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.4, 9, 12), new THREE.MeshBasicMaterial({ color: axis.color }));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(axis.dir.x, axis.dir.y, axis.dir.z));
    cone.position.copy(tip);
    cone.raycast = () => undefined;
    group.add(line, cone);
  }
  return group;
}

function buildGroundShadow(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.ShadowMaterial({ opacity: 0.16 }));
  mesh.position.z = -0.3;
  mesh.receiveShadow = true;
  mesh.raycast = () => undefined;
  return mesh;
}

function clearGroup(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child);
    disposeDrawings(child);
  }
}

function disposeDrawings(object: THREE.Object3D): void {
  object.traverse((child) => {
    const drawable = child as THREE.Mesh;
    if (drawable.geometry) drawable.geometry.dispose();
    const material = drawable.material as THREE.Material | THREE.Material[] | undefined;
    const list = Array.isArray(material) ? material : material ? [material] : [];
    for (const item of list) {
      if (item.userData?.shared) continue;
      item.dispose();
    }
  });
}

function expandByGroup(group: THREE.Group, box: THREE.Box3): void {
  const childBox = new THREE.Box3();
  for (const child of group.children) {
    childBox.setFromObject(child);
    if (!childBox.isEmpty() && Number.isFinite(childBox.min.x)) box.union(childBox);
  }
}
