/**
 * The geometry kernel is the part of a CAD program that does solid math.
 *
 * Version 1 has one operation: extrude a closed profile into a mesh.
 * The function below is the only door the rest of the app uses.
 *
 * A future version can replace `meshKernel` with a kernel that understands
 * booleans, fillets, and holes — for example replicad (OpenCascade compiled
 * to WebAssembly) or manifold-3d. Sketches, the feature tree, and the
 * viewer can stay as they are, because they never see the kernel's internals.
 * They only pass a profile in and get a triangle mesh out.
 */

import { extrudeProfile } from '../geometry/mesh';
import type { Plane } from '../geometry/planes';
import type { Profile, TriangleMesh } from '../types';

export interface GeometryKernel {
  extrude(profile: Profile, plane: Plane, depthMm: number): TriangleMesh;
}

export const meshKernel: GeometryKernel = {
  extrude: extrudeProfile,
};
