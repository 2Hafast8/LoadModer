export interface VoxelVolumeInput {
  width: number;
  height: number;
  length: number;
  palette: Array<{ color: [number, number, number] }>;
  voxels: number[];
}

export interface OnDemandVoxel3dRenderer {
  readonly backend: "webgl" | "canvas2d";
  yaw: number;
  pitch: number;
  zoom: number;
  setVolume(vol: VoxelVolumeInput, maxYInclusive?: number): void;
  render(): void;
  dispose(): void;
}

const VERT_SRC = `
attribute vec3 aPos;
attribute vec3 aColor;
uniform mat4 uMvp;
varying vec3 vColor;
void main() {
  vColor = aColor;
  gl_Position = uMvp * vec4(aPos, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
}
`;

// 6 cube faces with outward neighbor offsets, 4 quad corners (CCW from outside), 6 triangle verts, and directional shade
const FACES: Array<{
  dx: number;
  dy: number;
  dz: number;
  shade: number;
  quad: [number, number, number][];
  verts: [number, number, number][];
}> = [
  {
    dx: 0, dy: 1, dz: 0, shade: 1.0,
    quad: [[0,1,0],[0,1,1],[1,1,1],[1,1,0]],
    verts: [[0,1,0],[0,1,1],[1,1,1],[0,1,0],[1,1,1],[1,1,0]],
  },
  {
    dx: 0, dy: -1, dz: 0, shade: 0.55,
    quad: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]],
    verts: [[0,0,0],[1,0,1],[0,0,1],[0,0,0],[1,0,0],[1,0,1]],
  },
  {
    dx: 1, dy: 0, dz: 0, shade: 0.85,
    quad: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]],
    verts: [[1,0,0],[1,1,0],[1,1,1],[1,0,0],[1,1,1],[1,0,1]],
  },
  {
    dx: -1, dy: 0, dz: 0, shade: 0.72,
    quad: [[0,0,0],[0,0,1],[0,1,1],[0,1,0]],
    verts: [[0,0,0],[0,1,1],[0,1,0],[0,0,0],[0,0,1],[0,1,1]],
  },
  {
    dx: 0, dy: 0, dz: 1, shade: 0.9,
    quad: [[0,0,1],[1,0,1],[1,1,1],[0,1,1]],
    verts: [[0,0,1],[1,0,1],[1,1,1],[0,0,1],[1,1,1],[0,1,1]],
  },
  {
    dx: 0, dy: 0, dz: -1, shade: 0.68,
    quad: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]],
    verts: [[0,0,0],[1,1,0],[1,0,0],[0,0,0],[0,1,0],[1,1,0]],
  },
];

function multiplyMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function perspectiveMat4(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / Math.max(0.1, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function lookAtMat4(
  eye: [number, number, number],
  center: [number, number, number],
  up: [number, number, number]
): Float32Array {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen;
  zy /= zLen;
  zz /= zLen;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  const xLen = Math.hypot(xx, xy, xz) || 1;
  xx /= xLen;
  xy /= xLen;
  xz /= xLen;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const out = new Float32Array(16);
  out[0] = xx; out[4] = xy; out[8] = xz; out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[1] = yx; out[5] = yy; out[9] = yz; out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[3] = 0;  out[7] = 0;  out[11] = 0;  out[15] = 1;
  return out;
}

function tryAcquireWebglContext(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
  const attempts: Array<{ id: string; attrs?: WebGLContextAttributes }> = [
    {
      id: "webgl2",
      attrs: { alpha: true, antialias: false, depth: true, preserveDrawingBuffer: true },
    },
    {
      id: "webgl",
      attrs: { alpha: true, antialias: false, depth: true, preserveDrawingBuffer: true },
    },
    {
      id: "webgl",
      attrs: { preserveDrawingBuffer: true },
    },
    {
      id: "experimental-webgl",
      attrs: { preserveDrawingBuffer: true },
    },
  ];
  for (const attempt of attempts) {
    try {
      const ctx = canvas.getContext(attempt.id as any, attempt.attrs) as WebGLRenderingContext | null;
      if (ctx) return ctx;
    } catch {}
  }
  return null;
}

/**
 * Pure raw WebGL on-demand voxel renderer for Litematica schematics (zero Three.js overhead).
 * - Face culling omits all interior hidden faces.
 * - Zero requestAnimationFrame loop: only draws when render() is called on camera/layer change.
 * - Uses preserveDrawingBuffer: true so on-demand frames persist across Chromium composites.
 * - Explicitly frees GPU buffers, shaders, and loses WebGL context on dispose().
 */
export class OnDemandVoxelWebglRenderer implements OnDemandVoxel3dRenderer {
  readonly backend = "webgl" as const;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private posBuffer: WebGLBuffer | null = null;
  private colBuffer: WebGLBuffer | null = null;
  private vertexCount = 0;
  private uMvpLoc: WebGLUniformLocation | null = null;
  private aPosLoc = -1;
  private aColLoc = -1;
  private center: [number, number, number] = [0, 0, 0];
  private radius = 16;
  private disposed = false;

  yaw = Math.PI * 0.25;
  pitch = 0.55;
  zoom = 1.0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = tryAcquireWebglContext(canvas);
    if (!gl) {
      throw new Error("WebGL context unavailable");
    }
    this.gl = gl;
    this.initPipeline(gl);
  }

  private initPipeline(gl: WebGLRenderingContext): void {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    if (!prog) throw new Error("Failed to create WebGL program");
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || "WebGL link error";
      gl.deleteProgram(prog);
      throw new Error(log);
    }
    this.program = prog;
    this.uMvpLoc = gl.getUniformLocation(prog, "uMvp");
    this.aPosLoc = gl.getAttribLocation(prog, "aPos");
    this.aColLoc = gl.getAttribLocation(prog, "aColor");
    this.posBuffer = gl.createBuffer();
    this.colBuffer = gl.createBuffer();

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0.035, 0.055, 0.047, 1.0);
  }

  private compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Failed to create shader");
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || "Shader compile error";
      gl.deleteShader(shader);
      throw new Error(log);
    }
    return shader;
  }

  setVolume(vol: VoxelVolumeInput, maxYInclusive?: number): void {
    if (this.disposed || !this.gl || !this.posBuffer || !this.colBuffer) return;
    const { width: w, height: h, length: l, voxels, palette } = vol;
    const maxY =
      typeof maxYInclusive === "number" ? Math.max(0, Math.min(h - 1, maxYInclusive)) : h - 1;
    const layerSize = w * l;

    const getVoxel = (x: number, y: number, z: number): number => {
      if (x < 0 || x >= w || y < 0 || y > maxY || z < 0 || z >= l) return 0;
      return voxels[y * layerSize + z * w + x] || 0;
    };

    const positions: number[] = [];
    const colors: number[] = [];
    const MAX_VERTS = 420_000;

    for (let y = 0; y <= maxY; y++) {
      for (let z = 0; z < l; z++) {
        for (let x = 0; x < w; x++) {
          const slot = voxels[y * layerSize + z * w + x];
          if (!slot) continue;
          const pal = palette[slot - 1];
          const r = (pal?.color?.[0] ?? 180) / 255;
          const g = (pal?.color?.[1] ?? 180) / 255;
          const b = (pal?.color?.[2] ?? 180) / 255;

          for (const face of FACES) {
            if (getVoxel(x + face.dx, y + face.dy, z + face.dz) !== 0) continue;
            if (positions.length / 3 + 6 > MAX_VERTS) break;
            const cr = r * face.shade;
            const cg = g * face.shade;
            const cb = b * face.shade;
            for (const v of face.verts) {
              positions.push(x + v[0], y + v[1], z + v[2]);
              colors.push(cr, cg, cb);
            }
          }
        }
      }
    }

    this.center = [w / 2, (maxY + 1) / 2, l / 2];
    this.radius = Math.max(4, Math.hypot(w, h, l) * 0.72);
    this.vertexCount = positions.length / 3;

    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(colors), gl.STATIC_DRAW);
    this.render();
  }

  render(): void {
    if (this.disposed || !this.gl || !this.program || !this.posBuffer || !this.colBuffer) return;
    const gl = this.gl;
    const cw = Math.max(1, this.canvas.width);
    const ch = Math.max(1, this.canvas.height);
    gl.viewport(0, 0, cw, ch);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.vertexCount === 0) return;

    const dist = Math.max(3, (this.radius * 1.9) / Math.max(0.25, Math.min(4.0, this.zoom)));
    const clampedPitch = Math.max(-1.45, Math.min(1.45, this.pitch));
    const eye: [number, number, number] = [
      this.center[0] + dist * Math.cos(clampedPitch) * Math.cos(this.yaw),
      this.center[1] + dist * Math.sin(clampedPitch),
      this.center[2] + dist * Math.cos(clampedPitch) * Math.sin(this.yaw),
    ];

    const proj = perspectiveMat4((48 * Math.PI) / 180, cw / ch, 0.2, Math.max(500, dist * 4));
    const view = lookAtMat4(eye, this.center, [0, 1, 0]);
    const mvp = multiplyMat4(proj, view);

    gl.useProgram(this.program);
    if (this.uMvpLoc) {
      gl.uniformMatrix4fv(this.uMvpLoc, false, mvp);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.enableVertexAttribArray(this.aPosLoc);
    gl.vertexAttribPointer(this.aPosLoc, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuffer);
    gl.enableVertexAttribArray(this.aColLoc);
    gl.vertexAttribPointer(this.aColLoc, 3, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    if (gl) {
      try {
        if (this.posBuffer) gl.deleteBuffer(this.posBuffer);
        if (this.colBuffer) gl.deleteBuffer(this.colBuffer);
        if (this.program) gl.deleteProgram(this.program);
        const loseExt = gl.getExtension("WEBGL_lose_context");
        loseExt?.loseContext();
      } catch {}
    }
    this.gl = null;
    this.program = null;
    this.posBuffer = null;
    this.colBuffer = null;
    this.vertexCount = 0;
  }
}

interface SoftwareQuadFace {
  // 4 corners packed as [x0,y0,z0, x1,y1,z1, x2,y2,z2, x3,y3,z3]
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
  coords: [
    number, number, number,
    number, number, number,
    number, number, number,
    number, number, number,
  ];
  fill: string;
}

const MAX_SW_FACES = 18_000;

/**
 * Software 3D Canvas2D voxel renderer fallback.
 * Guarantees 3D Preview always works inside Electron OSR (offscreen: true) and transparent
 * windows where Chromium disables WebGL, with zero RAF loop and zero VRAM allocation.
 */
export class OnDemandVoxelCanvas3dRenderer implements OnDemandVoxel3dRenderer {
  readonly backend = "canvas2d" as const;
  private ctx: CanvasRenderingContext2D | null = null;
  private faces: SoftwareQuadFace[] = [];
  private center: [number, number, number] = [0, 0, 0];
  private radius = 16;
  private disposed = false;

  yaw = Math.PI * 0.25;
  pitch = 0.55;
  zoom = 1.0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D canvas context unavailable");
    }
    this.ctx = ctx;
  }

  setVolume(vol: VoxelVolumeInput, maxYInclusive?: number): void {
    if (this.disposed || !this.ctx) return;
    const { width: w, height: h, length: l, voxels, palette } = vol;
    const maxY =
      typeof maxYInclusive === "number" ? Math.max(0, Math.min(h - 1, maxYInclusive)) : h - 1;
    const layerSize = w * l;

    // Count occupied blocks to choose an adaptive stride if the volume would exceed MAX_SW_FACES
    let nonAir = 0;
    for (let y = 0; y <= maxY; y++) {
      const yOff = y * layerSize;
      for (let i = 0; i < layerSize; i++) {
        if (voxels[yOff + i]) nonAir++;
      }
    }
    const stride = nonAir > 18_000 ? 3 : nonAir > 6_500 ? 2 : 1;

    const getVoxel = (x: number, y: number, z: number): number => {
      if (x < 0 || x >= w || y < 0 || y > maxY || z < 0 || z >= l) return 0;
      return voxels[y * layerSize + z * w + x] || 0;
    };

    const faces: SoftwareQuadFace[] = [];
    for (let y = 0; y <= maxY && faces.length < MAX_SW_FACES; y += stride) {
      for (let z = 0; z < l && faces.length < MAX_SW_FACES; z += stride) {
        for (let x = 0; x < w && faces.length < MAX_SW_FACES; x += stride) {
          const slot = voxels[y * layerSize + z * w + x];
          if (!slot) continue;
          const pal = palette[slot - 1];
          const r = pal?.color?.[0] ?? 180;
          const g = pal?.color?.[1] ?? 180;
          const b = pal?.color?.[2] ?? 180;

          for (const face of FACES) {
            if (getVoxel(x + face.dx * stride, y + face.dy * stride, z + face.dz * stride) !== 0) {
              continue;
            }
            if (faces.length >= MAX_SW_FACES) break;
            const cr = Math.max(0, Math.min(255, Math.round(r * face.shade)));
            const cg = Math.max(0, Math.min(255, Math.round(g * face.shade)));
            const cb = Math.max(0, Math.min(255, Math.round(b * face.shade)));
            const q = face.quad;
            const s = stride;
            faces.push({
              cx: x + (0.5 + face.dx * 0.5) * s,
              cy: y + (0.5 + face.dy * 0.5) * s,
              cz: z + (0.5 + face.dz * 0.5) * s,
              nx: face.dx,
              ny: face.dy,
              nz: face.dz,
              coords: [
                x + q[0][0] * s, y + q[0][1] * s, z + q[0][2] * s,
                x + q[1][0] * s, y + q[1][1] * s, z + q[1][2] * s,
                x + q[2][0] * s, y + q[2][1] * s, z + q[2][2] * s,
                x + q[3][0] * s, y + q[3][1] * s, z + q[3][2] * s,
              ],
              fill: `rgb(${cr},${cg},${cb})`,
            });
          }
        }
      }
    }

    this.faces = faces;
    this.center = [w / 2, (maxY + 1) / 2, l / 2];
    this.radius = Math.max(4, Math.hypot(w, h, l) * 0.72);
    this.render();
  }

  render(): void {
    if (this.disposed || !this.ctx) return;
    const ctx = this.ctx;
    const cw = Math.max(1, this.canvas.width);
    const ch = Math.max(1, this.canvas.height);

    ctx.fillStyle = "#090D0B";
    ctx.fillRect(0, 0, cw, ch);
    if (this.faces.length === 0) return;

    const dist = Math.max(3, (this.radius * 1.9) / Math.max(0.25, Math.min(4.0, this.zoom)));
    const clampedPitch = Math.max(-1.45, Math.min(1.45, this.pitch));
    const eyeX = this.center[0] + dist * Math.cos(clampedPitch) * Math.cos(this.yaw);
    const eyeY = this.center[1] + dist * Math.sin(clampedPitch);
    const eyeZ = this.center[2] + dist * Math.cos(clampedPitch) * Math.sin(this.yaw);

    const proj = perspectiveMat4((48 * Math.PI) / 180, cw / ch, 0.2, Math.max(500, dist * 4));
    const view = lookAtMat4([eyeX, eyeY, eyeZ], this.center, [0, 1, 0]);
    const m = multiplyMat4(proj, view);
    const halfW = cw * 0.5;
    const halfH = ch * 0.5;

    const drawList: Array<{
      depthSq: number;
      x0: number; y0: number;
      x1: number; y1: number;
      x2: number; y2: number;
      x3: number; y3: number;
      fill: string;
    }> = [];

    for (let i = 0; i < this.faces.length; i++) {
      const f = this.faces[i];
      const vx = eyeX - f.cx;
      const vy = eyeY - f.cy;
      const vz = eyeZ - f.cz;
      // World-space backface culling before projection
      if (vx * f.nx + vy * f.ny + vz * f.nz <= 0) continue;

      const c = f.coords;
      const w0 = m[3] * c[0] + m[7] * c[1] + m[11] * c[2] + m[15];
      const w1 = m[3] * c[3] + m[7] * c[4] + m[11] * c[5] + m[15];
      const w2 = m[3] * c[6] + m[7] * c[7] + m[11] * c[8] + m[15];
      const w3 = m[3] * c[9] + m[7] * c[10] + m[11] * c[11] + m[15];
      if (w0 <= 0.1 || w1 <= 0.1 || w2 <= 0.1 || w3 <= 0.1) continue;

      const x0 = ((m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12]) / w0 + 1) * halfW;
      const y0 = (1 - (m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13]) / w0) * halfH;
      const x1 = ((m[0] * c[3] + m[4] * c[4] + m[8] * c[5] + m[12]) / w1 + 1) * halfW;
      const y1 = (1 - (m[1] * c[3] + m[5] * c[4] + m[9] * c[5] + m[13]) / w1) * halfH;
      const x2 = ((m[0] * c[6] + m[4] * c[7] + m[8] * c[8] + m[12]) / w2 + 1) * halfW;
      const y2 = (1 - (m[1] * c[6] + m[5] * c[7] + m[9] * c[8] + m[13]) / w2) * halfH;
      const x3 = ((m[0] * c[9] + m[4] * c[10] + m[8] * c[11] + m[12]) / w3 + 1) * halfW;
      const y3 = (1 - (m[1] * c[9] + m[5] * c[10] + m[9] * c[11] + m[13]) / w3) * halfH;

      drawList.push({
        depthSq: vx * vx + vy * vy + vz * vz,
        x0, y0, x1, y1, x2, y2, x3, y3,
        fill: f.fill,
      });
    }

    drawList.sort((a, b) => b.depthSq - a.depthSq);

    ctx.lineWidth = 0.6;
    for (let i = 0; i < drawList.length; i++) {
      const q = drawList[i];
      ctx.beginPath();
      ctx.moveTo(q.x0, q.y0);
      ctx.lineTo(q.x1, q.y1);
      ctx.lineTo(q.x2, q.y2);
      ctx.lineTo(q.x3, q.y3);
      ctx.closePath();
      ctx.fillStyle = q.fill;
      ctx.strokeStyle = q.fill;
      ctx.fill();
      ctx.stroke();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.faces = [];
    this.ctx = null;
  }
}

/**
 * Creates a hardware-accelerated WebGL 3D renderer when available, or seamlessly falls back to
 * the software Canvas2D 3D voxel renderer in Electron OSR / restricted iGPU environments.
 */
export function createOnDemandVoxel3dRenderer(canvas: HTMLCanvasElement): OnDemandVoxel3dRenderer {
  try {
    return new OnDemandVoxelWebglRenderer(canvas);
  } catch {
    return new OnDemandVoxelCanvas3dRenderer(canvas);
  }
}
