//! Zero-dependency Hardware-Accelerated WebGL2 PBR Renderer for Nodera3D
//! with Triplanar Custom Textures, 2D Floor Plan Underlay Plane, and Exact Ray-Mesh Picking.

import {
  cameraPosition,
  computeViewProjMatrix,
  mat4Identity,
  mat4Invert,
  mat4Mul,
  mat4TRS,
  transformPointMat4,
  unprojectScreenRay,
  type DisplayMode3D,
  type ImportedPlan2D,
  type MeshData,
  type NodeTextureMeta,
  type OrbitCamera,
  type SceneNode,
  type Vec3,
} from "./types";

interface LocalAabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  posBuf: WebGLBuffer;
  norBuf: WebGLBuffer;
  colBuf: WebGLBuffer | null;
  hasVertexColor: boolean;
  idxBuf: WebGLBuffer;
  edgeBuf: WebGLBuffer;
  indexCount: number;
  edgeCount: number;
  cpu: MeshData;
  aabb: LocalAabb;
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vLocalPos;
out vec3 vLocalNormal;
out vec3 vColor;
void main() {
  vLocalPos = aPos;
  vLocalNormal = aNormal;
  vColor = aColor;
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  gl_Position = uViewProj * wp;
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vLocalPos;
in vec3 vLocalNormal;
in vec3 vColor;
uniform int uHasVertexColor;
uniform vec3 uBaseColor;
uniform float uRoughness;
uniform float uMetallic;
uniform float uOpacity;
uniform vec3 uCameraPos;
uniform int uFlatMode;
uniform int uSelected;
uniform float uExposure;
uniform sampler2D uTexture;
uniform int uHasTexture;
uniform int uTexMode;
uniform float uTexScale;
uniform vec2 uPlanarSize;
out vec4 fragColor;

vec3 acesToneMap(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec4 sampleObjectTexture() {
  if (uTexMode == 1) {
    vec2 uv = vec2(vLocalPos.x / max(uPlanarSize.x, 0.001) + 0.5, vLocalPos.z / max(uPlanarSize.y, 0.001) + 0.5);
    return texture(uTexture, uv);
  }
  vec3 blending = pow(abs(normalize(vLocalNormal)), vec3(4.0));
  blending /= max(blending.x + blending.y + blending.z, 0.0001);
  vec4 xaxis = texture(uTexture, vLocalPos.zy * uTexScale);
  vec4 yaxis = texture(uTexture, vLocalPos.xz * uTexScale);
  vec4 zaxis = texture(uTexture, vLocalPos.xy * uTexScale);
  return xaxis * blending.x + yaxis * blending.y + zaxis * blending.z;
}

void main() {
  if (uFlatMode == 1) {
    fragColor = vec4(uBaseColor, uOpacity);
    return;
  }
  if (uFlatMode == 2 && uHasTexture == 1) {
    vec4 tex = sampleObjectTexture();
    float alpha = tex.a * uOpacity;
    if (alpha < 0.02) discard;
    fragColor = vec4(tex.rgb * uBaseColor, alpha);
    return;
  }

  vec3 albedo = (uHasVertexColor == 1) ? vColor : uBaseColor;
  float alphaOut = uOpacity;
  if (uHasTexture == 1) {
    vec4 tex = sampleObjectTexture();
    albedo = tex.rgb * mix(vec3(1.0), uBaseColor, 0.25);
    alphaOut *= tex.a;
  }

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L1 = normalize(vec3(0.55, 0.85, 0.45));
  vec3 L2 = normalize(vec3(-0.6, 0.35, -0.7));

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0) * 0.38;

  vec3 H1 = normalize(L1 + V);
  float shininess = mix(96.0, 8.0, clamp(uRoughness, 0.05, 1.0));
  float spec = pow(max(dot(N, H1), 0.0), shininess) * mix(0.25, 0.95, uMetallic);

  vec3 hemi = mix(vec3(0.22, 0.25, 0.30), vec3(0.42, 0.46, 0.52), N.y * 0.5 + 0.5);
  float contactAo = mix(0.76, 1.0, smoothstep(0.0, 0.45, max(vWorldPos.y, 0.0)));
  vec3 col = albedo * contactAo * (hemi + vec3(1.0, 0.98, 0.94) * diff1 * 0.82 + vec3(0.7, 0.84, 1.0) * diff2);
  col += mix(vec3(1.0), albedo, uMetallic) * spec * 0.62;
  col = acesToneMap(col * uExposure);
  if (uSelected == 1) {
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.2);
    col = mix(col, vec3(0.09, 0.55, 1.0), 0.18 + rim * 0.45);
  }
  fragColor = vec4(col, alphaOut);
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`WebGL2 shader compile error: ${info}`);
  }
  return s;
}

function computeLocalAabb(positions: number[]): LocalAabb {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    return { minX: -0.1, minY: -0.1, minZ: -0.1, maxX: 0.1, maxY: 0.1, maxZ: 0.1 };
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

function rayIntersectsAabb(o: Vec3, d: Vec3, b: LocalAabb): boolean {
  let tmin = -Infinity;
  let tmax = Infinity;
  const axes: [number, number, number, number][] = [
    [o.x, d.x, b.minX, b.maxX],
    [o.y, d.y, b.minY, b.maxY],
    [o.z, d.z, b.minZ, b.maxZ],
  ];
  for (const [orig, dir, mn, mx] of axes) {
    if (Math.abs(dir) < 1e-8) {
      if (orig < mn || orig > mx) return false;
    } else {
      let t1 = (mn - orig) / dir;
      let t2 = (mx - orig) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
  }
  return tmax >= 0;
}

/** Exact Möller–Trumbore ray-triangle intersection (returns positive t or null). */
function rayTriangleHit(
  o: Vec3,
  d: Vec3,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): number | null {
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const hx = d.y * e2z - d.z * e2y;
  const hy = d.z * e2x - d.x * e2z;
  const hz = d.x * e2y - d.y * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-8) return null;
  const invDet = 1.0 / det;
  const sx = o.x - ax, sy = o.y - ay, sz = o.z - az;
  const u = (sx * hx + sy * hy + sz * hz) * invDet;
  if (u < 0.0 || u > 1.0) return null;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (d.x * qx + d.y * qy + d.z * qz) * invDet;
  if (v < 0.0 || u + v > 1.0) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > 1e-4 ? t : null;
}

export class NoderaWebGL2Renderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private meshCache = new Map<string, GpuMesh>();
  private textures = new Map<string, WebGLTexture>();
  private gridVao: WebGLVertexArrayObject | null = null;
  private gridCount = 0;
  private unitQuadVao: WebGLVertexArrayObject | null = null;

  private uModel: WebGLUniformLocation | null;
  private uViewProj: WebGLUniformLocation | null;
  private uHasVertexColor: WebGLUniformLocation | null;
  private uBaseColor: WebGLUniformLocation | null;
  private uRoughness: WebGLUniformLocation | null;
  private uMetallic: WebGLUniformLocation | null;
  private uOpacity: WebGLUniformLocation | null;
  private uCameraPos: WebGLUniformLocation | null;
  private uFlatMode: WebGLUniformLocation | null;
  private uSelected: WebGLUniformLocation | null;
  private uExposure: WebGLUniformLocation | null;
  private uTexture: WebGLUniformLocation | null;
  private uHasTexture: WebGLUniformLocation | null;
  private uTexMode: WebGLUniformLocation | null;
  private uTexScale: WebGLUniformLocation | null;
  private uPlanarSize: WebGLUniformLocation | null;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, preserveDrawingBuffer: true });
    if (!gl) {
      throw new Error("WebGL2 is not available on this device.");
    }
    this.gl = gl;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = prog;

    this.uModel = gl.getUniformLocation(prog, "uModel");
    this.uViewProj = gl.getUniformLocation(prog, "uViewProj");
    this.uHasVertexColor = gl.getUniformLocation(prog, "uHasVertexColor");
    this.uBaseColor = gl.getUniformLocation(prog, "uBaseColor");
    this.uRoughness = gl.getUniformLocation(prog, "uRoughness");
    this.uMetallic = gl.getUniformLocation(prog, "uMetallic");
    this.uOpacity = gl.getUniformLocation(prog, "uOpacity");
    this.uCameraPos = gl.getUniformLocation(prog, "uCameraPos");
    this.uFlatMode = gl.getUniformLocation(prog, "uFlatMode");
    this.uSelected = gl.getUniformLocation(prog, "uSelected");
    this.uExposure = gl.getUniformLocation(prog, "uExposure");
    this.uTexture = gl.getUniformLocation(prog, "uTexture");
    this.uHasTexture = gl.getUniformLocation(prog, "uHasTexture");
    this.uTexMode = gl.getUniformLocation(prog, "uTexMode");
    this.uTexScale = gl.getUniformLocation(prog, "uTexScale");
    this.uPlanarSize = gl.getUniformLocation(prog, "uPlanarSize");

    this.initGrid(24, 1.0);
    this.initUnitQuad();
  }

  private initGrid(halfExtent: number, step: number) {
    const gl = this.gl;
    const pos: number[] = [];
    const nor: number[] = [];
    for (let i = -halfExtent; i <= halfExtent; i += step) {
      pos.push(i, 0.002, -halfExtent, i, 0.002, halfExtent);
      pos.push(-halfExtent, 0.002, i, halfExtent, 0.002, i);
      nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const pb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, pb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const nb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, nb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(nor), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    this.gridVao = vao;
    this.gridCount = pos.length / 3;
  }

  private initUnitQuad() {
    const gl = this.gl;
    // Unit horizontal quad [-0.5, 0.5] in X and Z at Y=0
    const pos = new Float32Array([
      -0.5, 0, -0.5,
      0.5, 0, -0.5,
      0.5, 0, 0.5,
      -0.5, 0, -0.5,
      0.5, 0, 0.5,
      -0.5, 0, 0.5,
    ]);
    const nor = new Float32Array([
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
    ]);
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const pb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, pb);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const nb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, nb);
    gl.bufferData(gl.ARRAY_BUFFER, nor, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    this.unitQuadVao = vao;
  }

  public uploadTexture(key: string, dataUrl: string, clampToEdge = false, onLoaded?: () => void) {
    const gl = this.gl;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const existing = this.textures.get(key);
      if (existing) gl.deleteTexture(existing);
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      const wrap = clampToEdge ? gl.CLAMP_TO_EDGE : gl.REPEAT;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.textures.set(key, tex);
      onLoaded?.();
    };
    img.src = dataUrl;
  }

  public removeTexture(key: string) {
    const tex = this.textures.get(key);
    if (tex) {
      this.gl.deleteTexture(tex);
      this.textures.delete(key);
    }
  }

  public uploadMesh(key: string, mesh: MeshData) {
    if (this.meshCache.has(key)) return;
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.positions), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const norBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, norBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.normals), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    let colBuf: WebGLBuffer | null = null;
    const hasVertexColor = Boolean(mesh.colors && mesh.colors.length === mesh.positions.length && mesh.colors.length > 0);
    if (hasVertexColor && mesh.colors) {
      colBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.colors), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    } else {
      gl.disableVertexAttribArray(2);
      gl.vertexAttrib3f(2, 1.0, 1.0, 1.0);
    }

    const idxBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(mesh.indices), gl.STATIC_DRAW);

    const edgeBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, edgeBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(mesh.edge_indices), gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    this.meshCache.set(key, {
      vao,
      posBuf,
      norBuf,
      colBuf,
      hasVertexColor,
      idxBuf,
      edgeBuf,
      indexCount: mesh.indices.length,
      edgeCount: mesh.edge_indices.length,
      cpu: mesh,
      aabb: computeLocalAabb(mesh.positions),
    });
  }

  /**
   * Exact ray-mesh picking: clicking anywhere on any triangle of any visible 3D object
   * selects the frontmost hit node.
   */
  public pickNode(
    sx: number,
    sy: number,
    cssW: number,
    cssH: number,
    vp: Float32Array,
    nodes: SceneNode[],
    meshKeys: Map<number, string>,
    equipVisualScale = 1,
  ): number | null {
    const ray = unprojectScreenRay(sx, sy, cssW, cssH, vp);
    if (!ray) return null;

    let bestId: number | null = null;
    let bestWorldDist = Infinity;

    for (const node of nodes) {
      if (!node.visible) continue;
      const mkey = meshKeys.get(node.id);
      if (!mkey) continue;
      const gpu = this.meshCache.get(mkey);
      if (!gpu) continue;

      const eqMul = node.kind.kind === "equipment" ? equipVisualScale : 1;
      const effScale = eqMul === 1 ? node.scale : { x: node.scale.x * eqMul, y: node.scale.y * eqMul, z: node.scale.z * eqMul };
      const model = mat4TRS(node.position, node.rotation_deg, effScale);
      const invModel = mat4Invert(model);
      if (!invModel) continue;

      const localOrigin = transformPointMat4(invModel, ray.origin);
      const farWorld = {
        x: ray.origin.x + ray.dir.x * 100,
        y: ray.origin.y + ray.dir.y * 100,
        z: ray.origin.z + ray.dir.z * 100,
      };
      const localFar = transformPointMat4(invModel, farWorld);
      const ldx = localFar.x - localOrigin.x;
      const ldy = localFar.y - localOrigin.y;
      const ldz = localFar.z - localOrigin.z;
      const llen = Math.hypot(ldx, ldy, ldz) || 1;
      const localDir = { x: ldx / llen, y: ldy / llen, z: ldz / llen };

      if (!rayIntersectsAabb(localOrigin, localDir, gpu.aabb)) continue;

      const pos = gpu.cpu.positions;
      const idx = gpu.cpu.indices;
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const i0 = idx[i] * 3;
        const i1 = idx[i + 1] * 3;
        const i2 = idx[i + 2] * 3;
        const t = rayTriangleHit(
          localOrigin,
          localDir,
          pos[i0], pos[i0 + 1], pos[i0 + 2],
          pos[i1], pos[i1 + 1], pos[i1 + 2],
          pos[i2], pos[i2 + 1], pos[i2 + 2],
        );
        if (t !== null) {
          const hitLocal = {
            x: localOrigin.x + localDir.x * t,
            y: localOrigin.y + localDir.y * t,
            z: localOrigin.z + localDir.z * t,
          };
          const hitWorld = transformPointMat4(model, hitLocal);
          const worldDist = Math.hypot(
            hitWorld.x - ray.origin.x,
            hitWorld.y - ray.origin.y,
            hitWorld.z - ray.origin.z,
          );
          if (worldDist < bestWorldDist) {
            bestWorldDist = worldDist;
            bestId = node.id;
          }
        }
      }
    }

    return bestId;
  }

  public render(
    width: number,
    height: number,
    cam: OrbitCamera,
    nodes: SceneNode[],
    meshKeys: Map<number, string>,
    selectedId: number | null,
    displayMode: DisplayMode3D,
    showGrid: boolean,
    isDark: boolean,
    camOverride?: { eye: { x: number; y: number; z: number }; target: { x: number; y: number; z: number }; fovDeg: number } | null,
    exposure = 1.15,
    transparentBg = false,
    nodeTextures?: Record<number, NodeTextureMeta>,
    importedPlan2d?: ImportedPlan2D | null,
    equipVisualScale = 1,
  ): Float32Array {
    const gl = this.gl;
    gl.viewport(0, 0, width, height);
    if (transparentBg) {
      gl.clearColor(0.0, 0.0, 0.0, 0.0);
    } else if (isDark) {
      gl.clearColor(0.055, 0.068, 0.098, 1.0);
    } else {
      gl.clearColor(0.945, 0.96, 0.985, 1.0);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const eye = camOverride ? camOverride.eye : cameraPosition(cam);
    const vp = computeViewProjMatrix(cam, width, height, camOverride);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uViewProj, false, vp);
    gl.uniform3f(this.uCameraPos, eye.x, eye.y, eye.z);
    gl.uniform1f(this.uExposure, exposure);
    gl.uniform1i(this.uTexture, 0);

    gl.uniform1i(this.uHasVertexColor, 0);
    // 1. Ground Grid
    if (showGrid && this.gridVao) {
      gl.bindVertexArray(this.gridVao);
      gl.uniformMatrix4fv(this.uModel, false, mat4Identity());
      gl.uniform1i(this.uFlatMode, 1);
      gl.uniform1i(this.uHasTexture, 0);
      gl.uniform1i(this.uSelected, 0);
      if (isDark) {
        gl.uniform3f(this.uBaseColor, 0.35, 0.42, 0.55);
        gl.uniform1f(this.uOpacity, 0.28);
      } else {
        gl.uniform3f(this.uBaseColor, 0.45, 0.52, 0.64);
        gl.uniform1f(this.uOpacity, 0.25);
      }
      gl.drawArrays(gl.LINES, 0, this.gridCount);
    }

    // 2. Imported 2D Floor Plan Reference Plane (from Drafting Mode)
    if (importedPlan2d && importedPlan2d.visible && this.unitQuadVao) {
      const planTex = this.textures.get(importedPlan2d.textureKey);
      if (planTex) {
        gl.bindVertexArray(this.unitQuadVao);
        const planModel = mat4TRS(
          { x: 0, y: 0.008, z: 0 },
          { x: 0, y: 0, z: 0 },
          { x: importedPlan2d.widthM, y: 1, z: importedPlan2d.depthM },
        );
        gl.uniformMatrix4fv(this.uModel, false, planModel);
        gl.uniform1i(this.uFlatMode, 2);
        gl.uniform1i(this.uHasTexture, 1);
        gl.uniform1i(this.uTexMode, 1);
        gl.uniform2f(this.uPlanarSize, 1.0, 1.0);
        gl.uniform1i(this.uSelected, 0);
        gl.uniform3f(this.uBaseColor, 1.0, 1.0, 1.0);
        gl.uniform1f(this.uOpacity, importedPlan2d.opacity);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, planTex);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    }

    // 3. Scene Nodes (opaque first, transparent/xray second)
    const sorted = [...nodes]
      .filter((n) => n.visible)
      .sort((a, b) => b.material.opacity - a.material.opacity);

    for (const node of sorted) {
      const mkey = meshKeys.get(node.id);
      if (!mkey) continue;
      const gpu = this.meshCache.get(mkey);
      if (!gpu) continue;

      const eqMul = node.kind.kind === "equipment" ? equipVisualScale : 1;
      const effScale = eqMul === 1 ? node.scale : { x: node.scale.x * eqMul, y: node.scale.y * eqMul, z: node.scale.z * eqMul };
      const model = mat4TRS(node.position, node.rotation_deg, effScale);
      gl.bindVertexArray(gpu.vao);
      gl.uniformMatrix4fv(this.uModel, false, model);
      gl.uniform1i(this.uSelected, node.id === selectedId ? 1 : 0);

      const texMeta = nodeTextures?.[node.id];
      const gpuTex = texMeta ? this.textures.get(texMeta.key) : undefined;

      const opacity = displayMode === "xray" ? Math.min(0.32, node.material.opacity) : node.material.opacity;
      if (displayMode !== "wireframe") {
        gl.uniform1i(this.uFlatMode, 0);
        gl.uniform1i(this.uHasVertexColor, gpu.hasVertexColor ? 1 : 0);
        if (gpuTex && texMeta) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, gpuTex);
          gl.uniform1i(this.uHasTexture, 1);
          gl.uniform1i(this.uTexMode, 0);
          gl.uniform1f(this.uTexScale, texMeta.scale);
        } else {
          gl.uniform1i(this.uHasTexture, 0);
        }
        gl.uniform3f(
          this.uBaseColor,
          node.material.base_color[0],
          node.material.base_color[1],
          node.material.base_color[2],
        );
        gl.uniform1f(this.uRoughness, node.material.roughness);
        gl.uniform1f(this.uMetallic, node.material.metallic);
        gl.uniform1f(this.uOpacity, opacity);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.idxBuf);
        gl.drawElements(gl.TRIANGLES, gpu.indexCount, gl.UNSIGNED_INT, 0);
        if (gpuTex) gl.bindTexture(gl.TEXTURE_2D, null);
      }

      if (displayMode === "wireframe" || displayMode === "shaded_edges" || node.id === selectedId) {
        gl.uniform1i(this.uFlatMode, 1);
        gl.uniform1i(this.uHasTexture, 0);
        gl.uniform1i(this.uHasVertexColor, 0);
        if (node.id === selectedId) {
          gl.uniform3f(this.uBaseColor, 0.09, 0.55, 1.0);
          gl.uniform1f(this.uOpacity, 0.95);
        } else if (displayMode === "wireframe") {
          gl.uniform3f(
            this.uBaseColor,
            node.material.base_color[0],
            node.material.base_color[1],
            node.material.base_color[2],
          );
          gl.uniform1f(this.uOpacity, 0.92);
        } else {
          gl.uniform3f(this.uBaseColor, isDark ? 0.1 : 0.18, isDark ? 0.14 : 0.22, isDark ? 0.2 : 0.3);
          gl.uniform1f(this.uOpacity, 0.42);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.edgeBuf);
        gl.drawElements(gl.LINES, gpu.edgeCount, gl.UNSIGNED_INT, 0);
      }
    }

    gl.bindVertexArray(null);
    return vp;
  }

  public dispose() {
    const gl = this.gl;
    for (const m of this.meshCache.values()) {
      gl.deleteBuffer(m.posBuf);
      gl.deleteBuffer(m.norBuf);
      if (m.colBuf) gl.deleteBuffer(m.colBuf);
      gl.deleteBuffer(m.idxBuf);
      gl.deleteBuffer(m.edgeBuf);
      gl.deleteVertexArray(m.vao);
    }
    this.meshCache.clear();
    for (const t of this.textures.values()) {
      gl.deleteTexture(t);
    }
    this.textures.clear();
    gl.deleteProgram(this.program);
  }
}
