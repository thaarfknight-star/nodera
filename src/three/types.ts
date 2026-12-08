export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PbrMaterial {
  name: string;
  base_color: [number, number, number];
  roughness: number;
  metallic: number;
  emissive: [number, number, number];
  opacity: number;
}

export type PrimitiveSpec =
  | { shape: "box"; width: number; height: number; depth: number }
  | { shape: "cylinder"; radius: number; height: number; segments: number }
  | { shape: "sphere"; radius: number; rings: number; segments: number }
  | { shape: "cone"; radius: number; height: number; segments: number }
  | { shape: "plane"; width: number; depth: number }
  | { shape: "pyramid"; width: number; height: number; depth: number };

export type OpeningKind = "door" | "window";

export interface WallOpening {
  offset_m: number;
  width_m: number;
  sill_m: number;
  height_m: number;
  kind: OpeningKind;
}

export type BuildingSpec =
  | { building: "wall"; length: number; height: number; thickness: number; openings: WallOpening[] }
  | { building: "floor_slab"; width: number; depth: number; thickness: number }
  | { building: "column"; width: number; depth: number; height: number }
  | { building: "stairs"; width: number; total_height: number; total_run: number; steps: number };

export type EquipmentKind =
  | "rack19_u42"
  | "switch24"
  | "server2_u"
  | "ups_tower"
  | "nvr_box"
  | "camera_bullet"
  | "camera_dome"
  | "camera_ptz"
  | "camera_fisheye"
  | "access_point"
  | "desk_monitor";

export type NodeKind =
  | { kind: "primitive"; spec: PrimitiveSpec }
  | { kind: "building"; spec: BuildingSpec }
  | { kind: "equipment"; equip: EquipmentKind }
  | { kind: "group" };

export interface DeviceMeta {
  label: string;
  ip: string;
  model: string;
  status: string;
  fov_deg: number;
  range_m: number;
  tilt_deg: number;
}

export interface CoverageCell {
  x: number;
  z: number;
  camera_count: number;
}

export interface CoverageReport {
  cell_size_m: number;
  cells: CoverageCell[];
  total_cells: number;
  covered_cells: number;
  blind_spot_cells: number;
  coverage_percent: number;
}

export interface CableRun3D {
  id: number;
  from_id: number;
  to_id: number;
  cable_type: string;
  points: Vec3[];
  length_m: number;
}

export function isCameraNode(n: SceneNode): boolean {
  return (
    n.kind.kind === "equipment" &&
    (n.kind.equip === "camera_bullet" ||
      n.kind.equip === "camera_dome" ||
      n.kind.equip === "camera_ptz" ||
      n.kind.equip === "camera_fisheye")
  );
}

export interface SceneNode {
  id: number;
  name: string;
  parent_id?: number | null;
  layer: string;
  visible: boolean;
  locked: boolean;
  position: Vec3;
  rotation_deg: Vec3;
  scale: Vec3;
  kind: NodeKind;
  material: PbrMaterial;
  meta: DeviceMeta;
}

export interface Light3D {
  name: string;
  direction: Vec3;
  color: [number, number, number];
  intensity: number;
}

export interface SceneSnapshot {
  nodes: SceneNode[];
  cables: CableRun3D[];
  total_cable_meters: number;
  lights: Light3D[];
  material_presets: PbrMaterial[];
  can_undo: boolean;
  can_redo: boolean;
  total_triangles: number;
}

export interface MeshData {
  positions: number[];
  normals: number[];
  indices: number[];
  edge_indices: number[];
}

export type DisplayMode3D = "shaded" | "shaded_edges" | "wireframe" | "xray";
export type GizmoMode3D = "move" | "rotate" | "scale";

export interface OrbitCamera {
  target: Vec3;
  distance: number;
  yaw: number; // radians
  pitch: number; // radians
  fovDeg: number;
  ortho: boolean;
}

export function cameraPosition(cam: OrbitCamera): Vec3 {
  const cp = Math.cos(cam.pitch);
  return {
    x: cam.target.x + cam.distance * cp * Math.sin(cam.yaw),
    y: cam.target.y + cam.distance * Math.sin(cam.pitch),
    z: cam.target.z + cam.distance * cp * Math.cos(cam.yaw),
  };
}

/** Column-major 4x4 matrix math for WebGL2. */
export function mat4Identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

export function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / Math.max(0.01, aspect);
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

export function mat4Ortho(halfH: number, aspect: number, near: number, far: number): Float32Array {
  const halfW = halfH * Math.max(0.01, aspect);
  const m = new Float32Array(16);
  m[0] = 1 / halfW;
  m[5] = 1 / halfH;
  m[10] = -2 / (far - near);
  m[14] = -(far + near) / (far - near);
  m[15] = 1;
  return m;
}

export function mat4LookAt(eye: Vec3, center: Vec3, up: Vec3): Float32Array {
  let zx = eye.x - center.x;
  let zy = eye.y - center.y;
  let zz = eye.z - center.z;
  let zl = Math.hypot(zx, zy, zz) || 1;
  zx /= zl;
  zy /= zl;
  zz /= zl;

  let xx = up.y * zz - up.z * zy;
  let xy = up.z * zx - up.x * zz;
  let xz = up.x * zy - up.y * zx;
  let xl = Math.hypot(xx, xy, xz);
  if (xl < 1e-5) {
    xx = 1;
    xy = 0;
    xz = 0;
    xl = 1;
  }
  xx /= xl;
  xy /= xl;
  xz /= xl;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx;
  m[1] = yx;
  m[2] = zx;
  m[4] = xy;
  m[5] = yy;
  m[6] = zy;
  m[8] = xz;
  m[9] = yz;
  m[10] = zz;
  m[12] = -(xx * eye.x + xy * eye.y + xz * eye.z);
  m[13] = -(yx * eye.x + yy * eye.y + yz * eye.z);
  m[14] = -(zx * eye.x + zy * eye.y + zz * eye.z);
  m[15] = 1;
  return m;
}

export function mat4TRS(pos: Vec3, rotDeg: Vec3, scale: Vec3): Float32Array {
  const rx = (rotDeg.x * Math.PI) / 180;
  const ry = (rotDeg.y * Math.PI) / 180;
  const rz = (rotDeg.z * Math.PI) / 180;
  const [sx, cx] = [Math.sin(rx), Math.cos(rx)];
  const [sy, cy] = [Math.sin(ry), Math.cos(ry)];
  const [sz, cz] = [Math.sin(rz), Math.cos(rz)];

  // Z * Y * X Euler
  const r00 = cy * cz;
  const r01 = cz * sx * sy - cx * sz;
  const r02 = cx * cz * sy + sx * sz;
  const r10 = cy * sz;
  const r11 = cx * cz + sx * sy * sz;
  const r12 = -cz * sx + cx * sy * sz;
  const r20 = -sy;
  const r21 = cy * sx;
  const r22 = cx * cy;

  const m = new Float32Array(16);
  m[0] = r00 * scale.x;
  m[1] = r10 * scale.x;
  m[2] = r20 * scale.x;
  m[4] = r01 * scale.y;
  m[5] = r11 * scale.y;
  m[6] = r21 * scale.y;
  m[8] = r02 * scale.z;
  m[9] = r12 * scale.z;
  m[10] = r22 * scale.z;
  m[12] = pos.x;
  m[13] = pos.y;
  m[14] = pos.z;
  m[15] = 1;
  return m;
}

export function projectToScreen(
  p: Vec3,
  vp: Float32Array,
  w: number,
  h: number,
): { x: number; y: number; visible: boolean } {
  const cx = vp[0] * p.x + vp[4] * p.y + vp[8] * p.z + vp[12];
  const cy = vp[1] * p.x + vp[5] * p.y + vp[9] * p.z + vp[13];
  const cw = vp[3] * p.x + vp[7] * p.y + vp[11] * p.z + vp[15];
  if (cw <= 1e-4) return { x: 0, y: 0, visible: false };
  return {
    x: ((cx / cw) * 0.5 + 0.5) * w,
    y: (0.5 - (cy / cw) * 0.5) * h,
    visible: true,
  };
}
