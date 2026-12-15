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
  manual_mode?: boolean;
}

export interface ImportedPlan2D {
  textureKey: string;
  name: string;
  widthM: number;
  depthM: number;
  opacity: number;
  visible: boolean;
}

export interface SavedPlan2D {
  name: string;
  width_m: number;
  depth_m: number;
  opacity: number;
  visible: boolean;
  data_url: string;
}

export interface ExternalScene3D {
  nonce: number;
  path: string | null;
  title: string;
  plan_2d: SavedPlan2D | null;
}

export interface NodeTextureMeta {
  key: string;
  name: string;
  dataUrl: string;
  scale: number;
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
  model_scale?: number;
}

export interface MeshData {
  positions: number[];
  normals: number[];
  indices: number[];
  edge_indices: number[];
}

export type DisplayMode3D = "shaded" | "shaded_edges" | "wireframe" | "xray";
export type GizmoMode3D = "move" | "free_move" | "rotate" | "free_rotate" | "scale";

export interface OrbitCamera {
  target: Vec3;
  distance: number;
  yaw: number; // radians
  pitch: number; // radians
  fovDeg: number;
  ortho: boolean;
}

export type StandardViewName =
  | "top"
  | "bottom"
  | "front"
  | "back"
  | "left"
  | "right"
  | "sw_iso"
  | "se_iso"
  | "ne_iso"
  | "nw_iso";

export function presetOrbitForView(view: StandardViewName): { yaw: number; pitch: number; ortho: boolean } {
  switch (view) {
    case "top":
      return { yaw: 0, pitch: 1.54, ortho: true };
    case "bottom":
      return { yaw: 0, pitch: -1.54, ortho: true };
    case "front":
      return { yaw: 0, pitch: 0.005, ortho: true };
    case "back":
      return { yaw: Math.PI, pitch: 0.005, ortho: true };
    case "left":
      return { yaw: -Math.PI * 0.5, pitch: 0.005, ortho: true };
    case "right":
      return { yaw: Math.PI * 0.5, pitch: 0.005, ortho: true };
    case "sw_iso":
      return { yaw: -Math.PI * 0.25, pitch: 0.55, ortho: false };
    case "se_iso":
      return { yaw: Math.PI * 0.25, pitch: 0.55, ortho: false };
    case "ne_iso":
      return { yaw: Math.PI * 0.75, pitch: 0.55, ortho: false };
    case "nw_iso":
      return { yaw: -Math.PI * 0.75, pitch: 0.55, ortho: false };
  }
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

export function mat4Invert(m: Float32Array): Float32Array | null {
  const inv = new Float32Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-10) return null;
  det = 1.0 / det;

  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return inv;
}

export function transformPointMat4(m: Float32Array, p: Vec3): Vec3 {
  const x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12];
  const y = m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13];
  const z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14];
  const w = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15];
  if (Math.abs(w) > 1e-8) {
    return { x: x / w, y: y / w, z: z / w };
  }
  return { x, y, z };
}

export function unprojectScreenRay(
  sx: number,
  sy: number,
  w: number,
  h: number,
  vp: Float32Array,
): { origin: Vec3; dir: Vec3 } | null {
  const invVp = mat4Invert(vp);
  if (!invVp) return null;
  const ndcX = (sx / Math.max(1, w)) * 2 - 1;
  const ndcY = 1 - (sy / Math.max(1, h)) * 2;
  const nearP = transformPointMat4(invVp, { x: ndcX, y: ndcY, z: -1 });
  const farP = transformPointMat4(invVp, { x: ndcX, y: ndcY, z: 1 });
  const dx = farP.x - nearP.x;
  const dy = farP.y - nearP.y;
  const dz = farP.z - nearP.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  return {
    origin: nearP,
    dir: { x: dx / len, y: dy / len, z: dz / len },
  };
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

export function computeViewProjMatrix(
  cam: OrbitCamera,
  width: number,
  height: number,
  camOverride?: { eye: Vec3; target: Vec3; fovDeg: number } | null,
): Float32Array {
  const aspect = Math.max(1, width) / Math.max(1, height);
  const eye = camOverride ? camOverride.eye : cameraPosition(cam);
  const target = camOverride ? camOverride.target : cam.target;
  const view = mat4LookAt(eye, target, { x: 0, y: 1, z: 0 });
  const near = camOverride ? 0.08 : Math.max(0.1, Math.min(2.0, cam.distance * 0.002));
  const far = 4000;
  const proj = camOverride
    ? mat4Perspective((camOverride.fovDeg * Math.PI) / 180, aspect, near, far)
    : cam.ortho
      ? mat4Ortho(cam.distance * 0.42, aspect, -2000, 4000)
      : mat4Perspective((cam.fovDeg * Math.PI) / 180, aspect, near, far);
  return mat4Mul(proj, view);
}
