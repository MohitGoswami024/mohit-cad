/**
 * Binary STL export. STL is a list of triangles, which is what most
 * slicers and simple viewers can open. The mesh is already in millimetres.
 *
 * A binary STL file is:
 *   80 bytes of header text
 *   a 32-bit count of triangles
 *   50 bytes per triangle (normal, 3 vertices, and a 16-bit spacer)
 */

export function meshToStlBinary(meshes: { name: string; positions: Float32Array }[]): ArrayBuffer {
  let triangleCount = 0;
  for (const mesh of meshes) triangleCount += Math.floor(mesh.positions.length / 9);
  const buffer = new ArrayBuffer(84 + triangleCount * 50);
  const view = new DataView(buffer);
  const header = `Fieldline STL ${meshes.map((mesh) => mesh.name).join(', ')}`.slice(0, 80);
  for (let i = 0; i < 80; i++) view.setUint8(i, i < header.length ? header.charCodeAt(i) : 0);
  view.setUint32(80, triangleCount, true);
  let offset = 84;
  for (const mesh of meshes) {
    const positions = mesh.positions;
    for (let i = 0; i + 8 < positions.length; i += 9) {
      const ax = positions[i];
      const ay = positions[i + 1];
      const az = positions[i + 2];
      const bx = positions[i + 3];
      const by = positions[i + 4];
      const bz = positions[i + 5];
      const cx = positions[i + 6];
      const cy = positions[i + 7];
      const cz = positions[i + 8];
      let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      view.setFloat32(offset, nx, true);
      offset += 4;
      view.setFloat32(offset, ny, true);
      offset += 4;
      view.setFloat32(offset, nz, true);
      offset += 4;
      const coords = [ax, ay, az, bx, by, bz, cx, cy, cz];
      for (const coord of coords) {
        view.setFloat32(offset, coord, true);
        offset += 4;
      }
      view.setUint16(offset, 0, true);
      offset += 2;
    }
  }
  return buffer;
}
