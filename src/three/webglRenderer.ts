//! Zero-dependency Hardware-Accelerated WebGL2 PBR Renderer for Nodera3D.

import {
  cameraPosition,
  mat4Identity,
  mat4LookAt,
  mat4Mul,
  mat4Ortho,
  mat4Perspective,
  mat4TRS,
  type DisplayMode3D,
  type MeshData,
  type OrbitCamera,
  type SceneNode,
} from "./types";

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  posBuf: WebGLBuffer;
  norBuf: WebGLBuffer;
  idxBuf: WebGLBuffer;
  edgeBuf: WebGLBuffer;
  indexCount: number;
  edgeCount: number;
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  gl_Position = uViewProj * wp;
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
uniform vec3 uBaseColor;
uniform float uRoughness;
uniform float uMetallic;
uniform float uOpacity;
uniform vec3 uCameraPos;
uniform int uFlatMode;
uniform int uSelected;
uniform float uExposure;
out vec4 fragColor;
vec3 acesToneMap(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  if (uFlatMode == 1) {
    fragColor = vec4(uBaseColor, uOpacity);
    return;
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
  vec3 col = uBaseColor * contactAo * (hemi + vec3(1.0, 0.98, 0.94) * diff1 * 0.82 + vec3(0.7, 0.84, 1.0) * diff2);
  col += mix(vec3(1.0), uBaseColor, uMetallic) * spec * 0.62;
  col = acesToneMap(col * uExposure);
  if (uSelected == 1) {
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.2);
    col = mix(col, vec3(0.09, 0.55, 1.0), 0.18 + rim * 0.45);
  }
  fragColor = vec4(col, uOpacity);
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

export class NoderaWebGL2Renderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private meshCache = new Map<string, GpuMesh>();
  private gridVao: WebGLVertexArrayObject | null = null;
  private gridCount = 0;

  private uModel: WebGLUniformLocation | null;
  private uViewProj: WebGLUniformLocation | null;
  private uBaseColor: WebGLUniformLocation | null;
  private uRoughness: WebGLUniformLocation | null;
  private uMetallic: WebGLUniformLocation | null;
  private uOpacity: WebGLUniformLocation | null;
  private uCameraPos: WebGLUniformLocation | null;
  private uFlatMode: WebGLUniformLocation | null;
  private uSelected: WebGLUniformLocation | null;
  private uExposure: WebGLUniformLocation | null;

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
    this.uBaseColor = gl.getUniformLocation(prog, "uBaseColor");
    this.uRoughness = gl.getUniformLocation(prog, "uRoughness");
    this.uMetallic = gl.getUniformLocation(prog, "uMetallic");
    this.uOpacity = gl.getUniformLocation(prog, "uOpacity");
    this.uCameraPos = gl.getUniformLocation(prog, "uCameraPos");
    this.uFlatMode = gl.getUniformLocation(prog, "uFlatMode");
    this.uSelected = gl.getUniformLocation(prog, "uSelected");
    this.uExposure = gl.getUniformLocation(prog, "uExposure");

    this.initGrid(24, 1.0);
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
      idxBuf,
      edgeBuf,
      indexCount: mesh.indices.length,
      edgeCount: mesh.edge_indices.length,
    });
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

    const aspect = width / Math.max(1, height);
    const eye = camOverride ? camOverride.eye : cameraPosition(cam);
    const target = camOverride ? camOverride.target : cam.target;
    const view = mat4LookAt(eye, target, { x: 0, y: 1, z: 0 });
    const proj = camOverride
      ? mat4Perspective((camOverride.fovDeg * Math.PI) / 180, aspect, 0.08, 300)
      : cam.ortho
        ? mat4Ortho(cam.distance * 0.42, aspect, -200, 400)
        : mat4Perspective((cam.fovDeg * Math.PI) / 180, aspect, 0.1, 400);
    const vp = mat4Mul(proj, view);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uViewProj, false, vp);
    gl.uniform3f(this.uCameraPos, eye.x, eye.y, eye.z);
    gl.uniform1f(this.uExposure, exposure);

    // 1. Ground Grid
    if (showGrid && this.gridVao) {
      gl.bindVertexArray(this.gridVao);
      gl.uniformMatrix4fv(this.uModel, false, mat4Identity());
      gl.uniform1i(this.uFlatMode, 1);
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

    // 2. Scene Nodes (opaque first, transparent/xray second)
    const sorted = [...nodes]
      .filter((n) => n.visible)
      .sort((a, b) => b.material.opacity - a.material.opacity);

    for (const node of sorted) {
      const mkey = meshKeys.get(node.id);
      if (!mkey) continue;
      const gpu = this.meshCache.get(mkey);
      if (!gpu) continue;

      const model = mat4TRS(node.position, node.rotation_deg, node.scale);
      gl.bindVertexArray(gpu.vao);
      gl.uniformMatrix4fv(this.uModel, false, model);
      gl.uniform1i(this.uSelected, node.id === selectedId ? 1 : 0);

      const opacity = displayMode === "xray" ? Math.min(0.32, node.material.opacity) : node.material.opacity;
      if (displayMode !== "wireframe") {
        gl.uniform1i(this.uFlatMode, 0);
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
      }

      if (displayMode === "wireframe" || displayMode === "shaded_edges" || node.id === selectedId) {
        gl.uniform1i(this.uFlatMode, 1);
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
      gl.deleteBuffer(m.idxBuf);
      gl.deleteBuffer(m.edgeBuf);
      gl.deleteVertexArray(m.vao);
    }
    this.meshCache.clear();
    gl.deleteProgram(this.program);
  }
}
