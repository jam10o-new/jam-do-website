/* The player. The battle engine runs in the browser (in a Web Worker when available); this file draws and drives it. */
import { describeCard, TOOLTIPS } from './card-info.js';
import { engine, listReplays, loadReplayFile } from './compiled/client/bridge.js';
import { CHARACTERS } from './compiled/content/characters.js';

const COLORS = ['red', 'yellow', 'blue', 'purple', 'green', 'orange'];
const HEX = {
  red: '#e05252',
  yellow: '#e0c94a',
  blue: '#4a7fe0',
  purple: '#9a4ae0',
  green: '#4ac06a',
  orange: '#e08a3a',
};
const UNIT = 16;
const PLAY_TICKS_PER_SECOND = 8;
const DOUBLE_TAP_MS = 280;
const SWIPE_PLAY_PX = 36;
// While paused, turning the view one radian around the board moves the
// timeline by this many ticks. A full turn is a little over a hundred ticks.
const ROTATE_SCRUB_TICKS_PER_RADIAN = 22;

const $ = (id) => document.getElementById(id);

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function hexRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/* ------------------------------------------------------------- matrices --- */

function mat4Perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4LookAt(eye, center, up) {
  let z0 = eye[0] - center[0];
  let z1 = eye[1] - center[1];
  let z2 = eye[2] - center[2];
  let length = Math.hypot(z0, z1, z2) || 1;
  z0 /= length;
  z1 /= length;
  z2 /= length;
  let x0 = up[1] * z2 - up[2] * z1;
  let x1 = up[2] * z0 - up[0] * z2;
  let x2 = up[0] * z1 - up[1] * z0;
  length = Math.hypot(x0, x1, x2) || 1;
  x0 /= length;
  x1 /= length;
  x2 /= length;
  const y0 = z1 * x2 - z2 * x1;
  const y1 = z2 * x0 - z0 * x2;
  const y2 = z0 * x1 - z1 * x0;
  return new Float32Array([
    x0, y0, z0, 0,
    x1, y1, z1, 0,
    x2, y2, z2, 0,
    -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]),
    -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]),
    -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]),
    1,
  ]);
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/* --------------------------------------------------------------- board --- */

/**
 * A small 3D board view. The heightfield terrain is drawn with WebGL; entity
 * markers, health bars and labels are drawn on an aligned 2D overlay. If WebGL
 * is unavailable, a coarse projected terrain is drawn on the 2D canvas.
 * Each board owns its own camera so the battle and replay views do not fight
 * over one shared angle.
 */
class BoardView {
  constructor(glCanvas, overlayCanvas, shell) {
    this.glCanvas = glCanvas;
    this.overlay = overlayCanvas;
    this.shell = shell;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.defaultCamera = { yaw: 0.62, pitch: 0.82, zoom: 1, panX: 0, panZ: 0 };
    this.camera = { ...this.defaultCamera };
    /** Called after an orbit drag with the change in yaw, in radians. */
    this.onOrbit = null;
    this.terrain = null;
    this.tops = null;
    this.meshDirty = false;
    this.vertexCount = 0;
    this.vertexData = null;
    this.scene = null;
    this.viewProj = null;
    this.gl = null;
    this.program = null;
    this.vbo = null;
    this.aPos = -1;
    this.aColor = -1;
    this.uViewProj = null;
    this.initGL();
    this.attachControls();
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(shell);
    }
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  initGL() {
    try {
      const gl =
        this.glCanvas.getContext('webgl', { antialias: true, alpha: false }) ||
        this.glCanvas.getContext('experimental-webgl');
      if (!gl) {
        this.gl = null;
        return;
      }
      const vertexSource =
        'attribute vec3 aPos; attribute vec3 aColor; uniform mat4 uViewProj; varying vec3 vColor;' +
        'void main() { vColor = aColor; gl_Position = uViewProj * vec4(aPos, 1.0); }';
      const fragmentSource =
        'precision mediump float; varying vec3 vColor;' +
        'void main() { gl_FragColor = vec4(vColor, 1.0); }';
      const compile = (type, source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      };
      const vertex = compile(gl.VERTEX_SHADER, vertexSource);
      const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
      if (!vertex || !fragment) {
        this.gl = null;
        return;
      }
      const program = gl.createProgram();
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        this.gl = null;
        return;
      }
      gl.useProgram(program);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0.027, 0.027, 0.047, 1);
      this.gl = gl;
      this.program = program;
      this.aPos = gl.getAttribLocation(program, 'aPos');
      this.aColor = gl.getAttribLocation(program, 'aColor');
      this.uViewProj = gl.getUniformLocation(program, 'uViewProj');
      this.vbo = gl.createBuffer();
      this.glCanvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        this.gl = null;
        this.program = null;
        this.vbo = null;
      });
      this.glCanvas.addEventListener('webglcontextrestored', () => {
        this.gl = null;
        this.program = null;
        this.vbo = null;
        this.initGL();
        this.meshDirty = true;
      });
    } catch (error) {
      this.gl = null;
    }
  }

  resetView() {
    this.camera = { ...this.defaultCamera };
  }

  orbit(dx, dy) {
    this.camera.yaw -= dx * 0.008;
    this.camera.pitch = clamp(this.camera.pitch + dy * 0.006, 0.22, 1.45);
  }

  panPixels(dx, dy) {
    const dist = 108 / this.camera.zoom;
    const worldPerPixel = (0.767 * dist) / Math.max(1, this.height);
    const sy = Math.sin(this.camera.yaw);
    const cy = Math.cos(this.camera.yaw);
    this.camera.panX = clamp(this.camera.panX - (dx * cy + dy * sy) * worldPerPixel, -40, 40);
    this.camera.panZ = clamp(this.camera.panZ + (dx * sy - dy * cy) * worldPerPixel, -40, 40);
  }

  pinchInfo(pointers) {
    const [a, b] = [...pointers.values()];
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  }

  /** True when a pointer event started on the 3D board itself, not an overlay control. */
  isBoardTarget(target) {
    return !target || target === this.shell || target === this.glCanvas || target === this.overlay;
  }

  attachControls() {
    const shell = this.shell;
    const pointers = new Map();
    let pinch = null;
    let moved = false;
    let lastTap = 0;
    let tapX = 0;
    let tapY = 0;
    shell.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button > 2) return;
      // Buttons, cards, the timeline and other overlay controls sit on top of
      // the shell; only drags that start on the board itself move the camera.
      if (!this.isBoardTarget(event.target)) return;
      try {
        shell.setPointerCapture(event.pointerId);
      } catch (error) {
        /* ignore */
      }
      pointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        button: event.button,
        type: event.pointerType,
      });
      if (pointers.size === 1) moved = false;
      if (pointers.size === 2) pinch = this.pinchInfo(pointers);
      event.preventDefault();
    });
    shell.addEventListener('pointermove', (event) => {
      const pointer = pointers.get(event.pointerId);
      if (!pointer) return;
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      if (pointers.size === 1) {
        if (pointer.button === 1 || pointer.button === 2 || event.shiftKey) this.panPixels(dx, dy);
        else {
          const beforeYaw = this.camera.yaw;
          this.orbit(dx, dy);
          if (typeof this.onOrbit === 'function') this.onOrbit(this.camera.yaw - beforeYaw, dx, dy);
        }
      } else if (pointers.size === 2) {
        const info = this.pinchInfo(pointers);
        if (pinch) {
          if (pinch.dist > 0 && info.dist > 0) {
            this.camera.zoom = clamp(this.camera.zoom * (info.dist / pinch.dist), 0.45, 3.2);
          }
          this.panPixels(info.mx - pinch.mx, info.my - pinch.my);
        }
        pinch = info;
      }
      event.preventDefault();
    });
    const release = (event) => {
      const pointer = pointers.get(event.pointerId);
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = null;
      if (event.type === 'pointerup' && pointer && pointer.type !== 'mouse' && !moved && pointers.size === 0) {
        const now = performance.now();
        if (now - lastTap < 350 && Math.abs(event.clientX - tapX) < 32 && Math.abs(event.clientY - tapY) < 32) {
          this.resetView();
          lastTap = 0;
        } else {
          lastTap = now;
          tapX = event.clientX;
          tapY = event.clientY;
        }
      }
    };
    shell.addEventListener('pointerup', release);
    shell.addEventListener('pointercancel', release);
    shell.addEventListener('lostpointercapture', release);
    shell.addEventListener(
      'wheel',
      (event) => {
        if (!this.isBoardTarget(event.target)) return;
        event.preventDefault();
        this.camera.zoom = clamp(this.camera.zoom * Math.exp(-event.deltaY * 0.0014), 0.45, 3.2);
      },
      { passive: false },
    );
    shell.addEventListener('dblclick', (event) => {
      if (!this.isBoardTarget(event.target)) return;
      event.preventDefault();
      this.resetView();
    });
    shell.addEventListener('contextmenu', (event) => {
      if (this.isBoardTarget(event.target)) event.preventDefault();
    });
  }

  resize() {
    const rect = this.shell.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width <= 0 || height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (width === this.width && height === this.height && dpr === this.dpr) return;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    for (const canvas of [this.glCanvas, this.overlay]) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
  }

  setTerrain(meta) {
    this.terrain = { width: meta.width, depth: meta.depth, height: meta.height };
    this.tops = Int16Array.from(meta.tops);
    this.meshDirty = true;
  }

  resetTerrain(baseTops) {
    if (!this.tops || !baseTops) return;
    this.tops.set(baseTops);
    this.meshDirty = true;
  }

  applyTerrainDiff(diff) {
    if (!this.tops) return;
    for (const [index, top] of diff) this.tops[index] = top;
    this.meshDirty = true;
  }

  setScene(scene) {
    this.scene = scene;
  }

  computeViewProj() {
    const cam = this.camera;
    const aspect = this.width / this.height || 4 / 3;
    const target = [50 + cam.panX, 5, 50 + cam.panZ];
    const dist = 108 / cam.zoom;
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const eye = [
      target[0] + dist * cp * Math.sin(cam.yaw),
      target[1] + dist * sp,
      target[2] + dist * cp * Math.cos(cam.yaw),
    ];
    const view = mat4LookAt(eye, target, [0, 1, 0]);
    const projection = mat4Perspective((42 * Math.PI) / 180, aspect, 0.5, 500);
    return mat4Multiply(projection, view);
  }

  projectPoint(matrix, x, y, z) {
    const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
    if (cw <= 0.001) return null;
    return {
      x: (cx / cw * 0.5 + 0.5) * this.width,
      y: (1 - (cy / cw * 0.5 + 0.5)) * this.height,
      w: cw,
    };
  }

  uploadMesh() {
    if (!this.gl || !this.terrain || !this.tops) return;
    const width = this.terrain.width;
    const depth = this.terrain.depth;
    const tops = this.tops;
    const HOLE = -5;
    const heights = new Int16Array(width * depth);
    for (let i = 0; i < tops.length; i++) heights[i] = tops[i] >= 0 ? tops[i] + 1 : HOLE;
    let buffer = new Float32Array(Math.max(4096, width * depth * 36));
    let length = 0;
    const grow = (need) => {
      if (length + need <= buffer.length) return;
      const next = new Float32Array(Math.max(buffer.length * 2, length + need));
      next.set(buffer.subarray(0, length));
      buffer = next;
    };
    const vertex = (x, y, z, r, g, b) => {
      grow(6);
      buffer[length++] = x;
      buffer[length++] = y;
      buffer[length++] = z;
      buffer[length++] = r;
      buffer[length++] = g;
      buffer[length++] = b;
    };
    const quad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, r, g, b) => {
      vertex(ax, ay, az, r, g, b);
      vertex(bx, by, bz, r, g, b);
      vertex(cx, cy, cz, r, g, b);
      vertex(ax, ay, az, r, g, b);
      vertex(cx, cy, cz, r, g, b);
      vertex(dx, dy, dz, r, g, b);
    };
    for (let z = 0; z < depth; z++) {
      for (let x = 0; x < width; x++) {
        const index = z * width + x;
        const h = heights[index];
        const hole = tops[index] < 0;
        let r;
        let g;
        let b;
        if (hole) {
          r = 0.022;
          g = 0.022;
          b = 0.036;
        } else {
          const k = clamp((h - 10) / 9, 0, 1);
          r = 0.24 + 0.18 * k;
          g = 0.27 + 0.19 * k;
          b = 0.34 + 0.2 * k;
        }
        const tint = ((x + z) & 1 ? 0.93 : 1) * (0.97 + ((x * 7 + z * 13) % 5) * 0.015);
        r *= tint;
        g *= tint;
        b *= tint;
        quad(x, h, z, x, h, z + 1, x + 1, h, z + 1, x + 1, h, z, r, g, b);
        const wallBase = 0.82;
        // East wall
        const east = x + 1 >= width ? -3 : heights[index + 1];
        if (east < h) {
          const d = wallBase * 0.86;
          quad(x + 1, east, z, x + 1, h, z, x + 1, h, z + 1, x + 1, east, z + 1, r * d, g * d, b * d);
        }
        // West wall
        const west = x - 1 < 0 ? -3 : heights[index - 1];
        if (west < h) {
          const d = wallBase * 0.68;
          quad(x, west, z + 1, x, h, z + 1, x, h, z, x, west, z, r * d, g * d, b * d);
        }
        // South wall
        const south = z + 1 >= depth ? -3 : heights[index + width];
        if (south < h) {
          const d = wallBase * 0.78;
          quad(x, south, z + 1, x, h, z + 1, x + 1, h, z + 1, x + 1, south, z + 1, r * d, g * d, b * d);
        }
        // North wall
        const north = z - 1 < 0 ? -3 : heights[index - width];
        if (north < h) {
          const d = wallBase * 0.6;
          quad(x + 1, north, z, x + 1, h, z, x, h, z, x, north, z, r * d, g * d, b * d);
        }
      }
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, buffer.subarray(0, length), gl.STATIC_DRAW);
    this.vertexCount = length / 6;
    this.meshDirty = false;
  }

  terrainHeightAt(worldX, worldZ) {
    if (!this.tops || !this.terrain) return 10;
    const cx = Math.floor(worldX);
    const cz = Math.floor(worldZ);
    if (cx < 0 || cz < 0 || cx >= this.terrain.width || cz >= this.terrain.depth) return 10;
    const top = this.tops[cz * this.terrain.width + cx];
    return top >= 0 ? top + 1 : 10;
  }

  drawFallbackTerrain(ctx, matrix) {
    if (!this.tops || !this.terrain) return;
    const width = this.terrain.width;
    const depth = this.terrain.depth;
    const tops = this.tops;
    const step = 2;
    const cells = [];
    for (let z = 0; z < depth; z += step) {
      for (let x = 0; x < width; x += step) {
        let h = -1;
        let anySolid = false;
        for (let dz = 0; dz < step && z + dz < depth; dz++) {
          for (let dx = 0; dx < step && x + dx < width; dx++) {
            const top = tops[(z + dz) * width + x + dx];
            if (top >= 0) {
              anySolid = true;
              h = Math.max(h, top + 1);
            }
          }
        }
        if (!anySolid) h = -5;
        const center = this.projectPoint(matrix, x + step / 2, h, z + step / 2);
        if (!center) continue;
        cells.push({ x, z, h, depth: center.w, hole: !anySolid });
      }
    }
    cells.sort((a, b) => b.depth - a.depth);
    for (const cell of cells) {
      const p = [
        this.projectPoint(matrix, cell.x, cell.h, cell.z),
        this.projectPoint(matrix, cell.x + step, cell.h, cell.z),
        this.projectPoint(matrix, cell.x + step, cell.h, cell.z + step),
        this.projectPoint(matrix, cell.x, cell.h, cell.z + step),
      ];
      if (p.some((point) => point === null)) continue;
      ctx.beginPath();
      ctx.moveTo(p[0].x, p[0].y);
      ctx.lineTo(p[1].x, p[1].y);
      ctx.lineTo(p[2].x, p[2].y);
      ctx.lineTo(p[3].x, p[3].y);
      ctx.closePath();
      if (cell.hole) {
        ctx.fillStyle = '#07070f';
      } else {
        const k = clamp((cell.h - 10) / 9, 0, 1);
        const l = Math.round(48 + k * 42);
        ctx.fillStyle = `rgb(${l + 8}, ${l + 14}, ${l + 28})`;
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }
  }

  drawEntity(ctx, entity) {
    if (entity.kind === 'fighter') {
      const { base, top, radius, color, fighter, isPlayer } = entity;
      if (fighter.dead) {
        ctx.beginPath();
        ctx.ellipse(base.x, base.y, radius * 0.8, radius * 0.36, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(40,42,52,0.85)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(160,164,180,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(top.x - radius * 0.5, top.y - radius * 0.5);
        ctx.lineTo(top.x + radius * 0.5, top.y + radius * 0.5);
        ctx.moveTo(top.x + radius * 0.5, top.y - radius * 0.5);
        ctx.lineTo(top.x - radius * 0.5, top.y + radius * 0.5);
        ctx.stroke();
        return;
      }
      // Ground ring
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, radius, radius * 0.46, 0, 0, Math.PI * 2);
      ctx.fillStyle = hexRgba(color, 0.22);
      ctx.fill();
      ctx.strokeStyle = isPlayer ? '#ffffff' : color;
      ctx.lineWidth = isPlayer ? 2 : 2;
      ctx.stroke();
      // Pillar
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = hexRgba(color, 0.55);
      ctx.lineWidth = Math.max(2, radius * 0.34);
      ctx.stroke();
      // Body
      ctx.beginPath();
      ctx.arc(top.x, top.y, radius * 0.9, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(8,8,14,0.9)';
      ctx.stroke();
      if (fighter.hiddenTicks > 0) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (fighter.markTicks > 0) {
        ctx.beginPath();
        ctx.arc(top.x + radius * 0.75, top.y - radius * 0.75, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#ffe36a';
        ctx.fill();
      }
      // Health bar
      const barWidth = Math.max(38, radius * 3.4);
      const barHeight = 5;
      const barX = top.x - barWidth / 2;
      const barY = top.y - radius - 14;
      const share = clamp(fighter.health / Math.max(1, fighter.maxHealth || 300), 0, 1);
      ctx.fillStyle = 'rgba(4,5,10,0.75)';
      ctx.fillRect(barX - 1, barY - 1, barWidth + 2, barHeight + 2);
      ctx.fillStyle = color;
      ctx.fillRect(barX, barY, barWidth * share, barHeight);
      if (entity.name) {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e6e8f0';
        ctx.fillText(entity.name, top.x, barY - 4);
      }
      return;
    }
    if (entity.kind === 'spire') {
      const { base, top, radius, color } = entity;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = hexRgba(color, 0.5);
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(top.x, top.y - radius);
      ctx.lineTo(top.x + radius, top.y);
      ctx.lineTo(top.x, top.y + radius);
      ctx.lineTo(top.x - radius, top.y);
      ctx.closePath();
      ctx.fillStyle = hexRgba(color, 0.45);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      return;
    }
    if (entity.kind === 'turret') {
      const { base, color, radius } = entity;
      ctx.fillStyle = hexRgba(color, 0.9);
      ctx.fillRect(base.x - radius, base.y - radius, radius * 2, radius * 2);
      ctx.strokeStyle = 'rgba(8,8,14,0.9)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(base.x - radius, base.y - radius, radius * 2, radius * 2);
    }
    if (entity.kind === 'construct') {
      const { base, top, color, radius, construct } = entity;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.strokeStyle = hexRgba(color, 0.6);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(top.x, top.y - radius);
      ctx.lineTo(top.x + radius, top.y);
      ctx.lineTo(top.x, top.y + radius);
      ctx.lineTo(top.x - radius, top.y);
      ctx.closePath();
      const modeColor = construct.mode === 'sword' ? '#ff6b5e' : construct.mode === 'shield' ? '#69c7ff' : color;
      ctx.fillStyle = hexRgba(modeColor, 0.55);
      ctx.fill();
      ctx.strokeStyle = construct.tag === 'reality-bubble' ? hexRgba(color, 0.35) : modeColor;
      ctx.lineWidth = construct.tag === 'reality-bubble' ? 1 : 1.5;
      ctx.stroke();
      const share = clamp(construct.health / Math.max(1, construct.maxHealth), 0, 1);
      if (share < 1) {
        ctx.fillStyle = 'rgba(4,5,10,0.7)';
        ctx.fillRect(top.x - radius, top.y - radius - 7, radius * 2, 3);
        ctx.fillStyle = color;
        ctx.fillRect(top.x - radius, top.y - radius - 7, radius * 2 * share, 3);
      }
    }
  }

  /** Ground ring showing the selected card's reach around the player. */
  drawRange(ctx, range, fighterPoints, project) {
    if (!range) return;
    const center = fighterPoints[range.owner];
    if (!center) return;
    const cx = center.x;
    const cy = center.y - 0.9 + 0.06;
    const cz = center.z;
    const radius = range.units;
    if (!(radius > 0)) return;
    const segments = 72;
    const points = [];
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const point = project(cx + Math.cos(angle) * radius, cy, cz + Math.sin(angle) * radius);
      if (point) points.push(point);
    }
    if (points.length < 3) return;
    const color = HEX[range.color] || '#ffffff';
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    ctx.fillStyle = hexRgba(color, 0.07);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.78)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
    const label = project(cx, cy + 0.3, cz - radius);
    if (label) {
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(`range ${radius}`, label.x, label.y - 4);
    }
    ctx.restore();
  }

  /** Sample the arc of an in-flight card at progress 0..1. */
  arcPoint(from, to, progress, lift) {
    const t = clamp(progress, 0, 1);
    return {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t + Math.sin(Math.PI * t) * lift,
      z: from.z + (to.z - from.z) * t,
    };
  }

  drawInFlight(ctx, frame, points, project, alpha) {
    const inFlight = frame.inFlight;
    if (!inFlight || inFlight.length === 0) return;
    const displayTick = frame.tick + alpha;
    for (const item of inFlight) {
      const from = points[item.owner];
      const to = points[item.target] ?? from;
      if (!from || !to) continue;
      const color = HEX[item.color] || '#ffffff';
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const dist = Math.hypot(dx, dz);
      const lift = 0.6 + Math.min(6, dist * 0.08);
      const span = Math.max(1, item.dueTick - item.fromTick);
      const progress = item.dueTick <= item.fromTick ? 1 : clamp((displayTick - item.fromTick) / span, 0, 1);
      // Faint full trajectory, then a brighter recent trail.
      const samples = 14;
      const projectAt = (t) => project(this.arcPoint(from, to, t, lift));
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= samples; i++) {
        const p = projectAt(i / samples);
        if (!p) continue;
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else ctx.lineTo(p.x, p.y);
      }
      if (started) {
        ctx.strokeStyle = hexRgba(color, 0.22);
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      started = false;
      const trailStart = Math.max(0, progress - 0.3);
      for (let i = 0; i <= 6; i++) {
        const t = trailStart + ((progress - trailStart) * i) / 6;
        const p = projectAt(t);
        if (!p) continue;
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else ctx.lineTo(p.x, p.y);
      }
      if (started) {
        ctx.strokeStyle = hexRgba(color, 0.75);
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      const head = projectAt(progress);
      if (!head) continue;
      const kinds = item.kinds || [];
      const size = kinds.includes('damage') || kinds.includes('sinkhole') ? 7 : 5.5;
      const pulse = 0.75 + 0.25 * Math.sin(displayTick * 2.2 + item.seq);
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      if (kinds.includes('mark') && !kinds.includes('damage')) {
        ctx.beginPath();
        ctx.moveTo(head.x, head.y - size * pulse);
        ctx.lineTo(head.x + size * pulse, head.y);
        ctx.lineTo(head.x, head.y + size * pulse);
        ctx.lineTo(head.x - size * pulse, head.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (kinds.includes('destroy-terrain') && !kinds.includes('damage')) {
        ctx.fillRect(head.x - size * pulse, head.y - size * pulse, size * 2 * pulse, size * 2 * pulse);
        ctx.strokeRect(head.x - size * pulse, head.y - size * pulse, size * 2 * pulse, size * 2 * pulse);
      } else {
        ctx.beginPath();
        ctx.arc(head.x, head.y, size * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawBursts(ctx, bursts, points, project) {
    if (!bursts || bursts.length === 0) return;
    for (const burst of bursts) {
      const age = burst.age;
      if (age < 0 || age > 1.8) continue;
      const event = burst.event;
      const point = points[event.target] ?? points[event.owner];
      if (!point) continue;
      const screen = project(point.x, point.y + 1.0, point.z);
      if (!screen) continue;
      const color = event.result === 'resolved' ? HEX[event.color] || '#ffffff' : '#9aa0b4';
      const fade = clamp(1 - age / 1.8, 0, 1);
      const radius = 12 + age * 34;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3 * fade + 0.5;
      ctx.beginPath();
      ctx.ellipse(screen.x, screen.y, radius, radius * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (event.result === 'resolved') {
        ctx.fillStyle = hexRgba(color, 0.25 * fade);
        ctx.beginPath();
        ctx.ellipse(screen.x, screen.y, radius * 0.65, radius * 0.33, 0, 0, Math.PI * 2);
        ctx.fill();
        if (event.damage > 0) {
          ctx.font = '700 14px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(`-${event.damage}`, screen.x, screen.y - 16 - age * 20);
        }
      } else {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#c7cbdc';
        ctx.fillText(`fizzled${event.cause ? `: ${event.cause}` : ''}`, screen.x, screen.y - 12 - age * 12);
      }
      ctx.restore();
    }
  }

  render() {
    this.resize();
    if (!this.width || !this.height) return;
    const matrix = this.computeViewProj();
    this.viewProj = matrix;
    if (this.gl) {
      if (this.meshDirty) this.uploadMesh();
      const gl = this.gl;
      gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (this.vertexCount > 0) {
        gl.useProgram(this.program);
        gl.uniformMatrix4fv(this.uViewProj, false, matrix);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.enableVertexAttribArray(this.aPos);
        gl.enableVertexAttribArray(this.aColor);
        gl.vertexAttribPointer(this.aPos, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(this.aColor, 3, gl.FLOAT, false, 24, 12);
        gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
      }
    }
    const ctx = this.overlay.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (!this.gl) this.drawFallbackTerrain(ctx, matrix);
    if (!this.scene) return;
    const { colors, names, frame, nextFrame, alpha, playerSide, bursts, range } = this.scene;
    if (!frame) return;
    const entities = [];
    const project = (x, y, z) => this.projectPoint(matrix, x, y, z);
    const fighterPoints = [];
    (frame.fighters || []).forEach((fighter, index) => {
      let x = fighter.x;
      let y = fighter.y;
      let z = fighter.z;
      if (nextFrame && alpha > 0 && nextFrame.fighters && nextFrame.fighters[index]) {
        const next = nextFrame.fighters[index];
        x += (next.x - x) * alpha;
        y += (next.y - y) * alpha;
        z += (next.z - z) * alpha;
      }
      const wx = x / UNIT;
      const wy = y / UNIT + 0.05;
      const wz = z / UNIT;
      fighterPoints[index] = { x: wx, y: wy + 0.9, z: wz };
      const base = project(wx, wy, wz);
      const top = project(wx, wy + 1.6, wz);
      const side = project(wx + 0.55, wy, wz);
      if (!base || !top || !side) return;
      const radius = clamp(Math.hypot(side.x - base.x, side.y - base.y) * 1.3, 5, 30);
      entities.push({
        kind: 'fighter',
        depth: top.w,
        base,
        top,
        radius,
        color: HEX[colors[index]] || '#ffffff',
        name: names ? names[index] : '',
        fighter,
        isPlayer: index === playerSide,
      });
    });
    this.drawRange(ctx, range, fighterPoints, project);
    this.drawInFlight(ctx, frame, fighterPoints, project, alpha);
    for (const spire of frame.spires || []) {
      const wx = spire.x / UNIT;
      const wz = spire.z / UNIT;
      const wy = this.terrainHeightAt(wx, wz);
      const base = project(wx, wy, wz);
      const top = project(wx, wy + 1.8, wz);
      const side = project(wx + 0.5, wy + 1.8, wz);
      if (!base || !top || !side) continue;
      entities.push({
        kind: 'spire',
        depth: top.w,
        base,
        top,
        radius: clamp(Math.hypot(side.x - top.x, side.y - top.y) * 1.6, 5, 24),
        color: HEX[colors[spire.owner]] || '#ffffff',
      });
    }
    for (const turret of frame.turrets || []) {
      const wx = turret.x / UNIT;
      const wz = turret.z / UNIT;
      const wy = this.terrainHeightAt(wx, wz);
      const base = project(wx, wy, wz);
      if (!base) continue;
      entities.push({
        kind: 'turret',
        depth: base.w,
        base,
        radius: 5,
        color: HEX[colors[turret.owner]] || '#ffffff',
      });
    }
    // Area fields drawn as ground rings under everything else.
    for (const field of frame.fields || []) {
      const fx = field.x / UNIT;
      const fz = field.z / UNIT;
      const fr = Math.max(0.5, field.radius / UNIT);
      const ownerColor = HEX[colors[field.owner]] || '#ffffff';
      const points = [];
      for (let i = 0; i < 20; i++) {
        const angle = (Math.PI * 2 * i) / 20;
        const px = fx + Math.cos(angle) * fr;
        const pz = fz + Math.sin(angle) * fr;
        const point = project(px, this.terrainHeightAt(px, pz) + 0.06, pz);
        if (point) points.push(point);
      }
      if (points.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.closePath();
      const alpha = field.tag === 'blueprint-fragment' ? 0.08 : 0.13;
      ctx.fillStyle = hexRgba(ownerColor, alpha);
      ctx.fill();
      ctx.strokeStyle = hexRgba(ownerColor, 0.5);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    for (const construct of frame.constructs || []) {
      const wx = construct.x / UNIT;
      const wz = construct.z / UNIT;
      const wy = this.terrainHeightAt(wx, wz);
      const base = project(wx, wy, wz);
      const top = project(wx, wy + 0.8, wz);
      if (!base || !top) continue;
      entities.push({
        kind: 'construct',
        depth: base.w,
        base,
        top,
        radius: clamp(4 + (construct.radius / UNIT) * 4, 5, 24),
        color: HEX[colors[construct.owner]] || '#ffffff',
        construct,
      });
    }
    entities.sort((a, b) => b.depth - a.depth);
    for (const entity of entities) this.drawEntity(ctx, entity);
    this.drawBursts(ctx, bursts, fighterPoints, project);
  }
}

/* --------------------------------------------------------------- menu --- */

let chosen = 'red';
let chosenCharacter = '';
let opponent = 'yellow';

function colourName(colour) {
  return colour ? colour[0].toUpperCase() + colour.slice(1) : '';
}

function colourLabel(character) {
  return character.secondary ? `${colourName(character.primary)}/${colourName(character.secondary)}` : colourName(character.primary);
}

const coloursEl = $('colours');
for (const colour of COLORS) {
  const button = document.createElement('button');
  button.className = 'colour';
  button.textContent = colourName(colour);
  button.style.background = HEX[colour];
  button.addEventListener('click', () => {
    chosen = colour;
    chosenCharacter = '';
    if (characterSelect) characterSelect.value = '';
    for (const other of coloursEl.children) other.classList.toggle('on', other === button);
    fillOpponents();
  });
  coloursEl.append(button);
}
coloursEl.firstElementChild.classList.add('on');

const characterSelect = $('character');
if (characterSelect) {
  const none = document.createElement('option');
  none.value = '';
  none.textContent = 'Colour archetype (choose above)';
  characterSelect.append(none);
  for (const character of CHARACTERS) {
    const option = document.createElement('option');
    option.value = character.id;
    option.textContent = `${character.name} — ${character.title} (${colourLabel(character)})`;
    characterSelect.append(option);
  }
  characterSelect.addEventListener('change', () => {
    chosenCharacter = characterSelect.value;
    const named = CHARACTERS.find((character) => character.id === chosenCharacter);
    if (named) {
      chosen = named.primary;
      for (const [index, colour] of COLORS.entries()) {
        const button = coloursEl.children[index];
        if (button) button.classList.toggle('on', colour === chosen);
      }
    }
    fillOpponents();
  });
}

const opponentSelect = $('opponent');
function fillOpponents() {
  opponentSelect.innerHTML = '';
  const playerCharacter = CHARACTERS.find((character) => character.id === chosenCharacter);
  const playerColour = playerCharacter ? playerCharacter.primary : chosen;
  for (const colour of COLORS) {
    if (colour === playerColour) continue;
    const option = document.createElement('option');
    option.value = colour;
    option.textContent = colourName(colour);
    opponentSelect.append(option);
  }
  for (const character of CHARACTERS) {
    if (character.id === chosenCharacter) continue;
    const option = document.createElement('option');
    option.value = `named:${character.id}`;
    option.textContent = `${character.name} — ${character.title} (${colourLabel(character)})`;
    opponentSelect.append(option);
  }
  opponent = opponentSelect.value;
}
fillOpponents();
opponentSelect.addEventListener('change', () => {
  opponent = opponentSelect.value;
});

/* --------------------------------------------------------------- views --- */

let activeView = 'menu';
const battleBoard = new BoardView($('board'), $('boardOverlay'), $('battleShell'));
const replayBoard = new BoardView($('replayBoard'), $('replayOverlay'), $('replayShell'));

const menuPanel = $('menuPanel');
const menuButton = $('menuButton');

function updateMenuAvailability() {
  const resume = $('navResume');
  if (resume) resume.classList.toggle('hidden', !session);
}

function setMenuOpen(open) {
  menuPanel.classList.toggle('hidden', !open);
  menuButton.classList.toggle('open', open);
  if (typeof menuButton.setAttribute === 'function') {
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  if (open) {
    hideInfoTip();
    updateMenuAvailability();
  }
  updateCardInfo();
}

function show(view) {
  activeView = view;
  setMenuOpen(false);
  for (const name of ['menu', 'battle', 'replay']) $(name).classList.toggle('hidden', name !== view);
  if (view === 'battle') {
    battleBoard.resize();
  } else {
    clearPendingCardTaps();
  }
  if (view === 'replay') replayBoard.resize();
  updateCardInfo();
}

menuButton.addEventListener('click', () => {
  setMenuOpen(menuPanel.classList.contains('hidden'));
});
$('navResume').addEventListener('click', () => {
  if (session) show('battle');
  else setMenuOpen(false);
});
$('navMenu').addEventListener('click', () => show('menu'));
$('navReplay').addEventListener('click', () => {
  show('replay');
  const replayFiles = $('replayFiles');
  if (replayFiles.children.length === 0 || (replayFiles.children.length === 1 && replayFiles.children[0].value === '')) {
    loadReplayFiles();
  }
});
if (typeof document.addEventListener === 'function') {
  document.addEventListener('pointerdown', (event) => {
    if (menuPanel.classList.contains('hidden')) return;
    const target = event.target;
    if (target === menuButton || target === menuPanel) return;
    if (menuButton.contains && menuButton.contains(target)) return;
    if (menuPanel.contains && menuPanel.contains(target)) return;
    setMenuOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || menuPanel.classList.contains('hidden')) return;
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    setMenuOpen(false);
  });
}
$('resetBattleView').addEventListener('click', () => battleBoard.resetView());
$('resetReplayView').addEventListener('click', () => replayBoard.resetView());
battleBoard.onOrbit = (yawDelta) => handleBattleOrbit(yawDelta);

/* --------------------------------------------------------------- battle --- */

let session = null;
let state = null;
let busy = false;
let baseTops = null;
let terrainApplied = 0;
let frames = null;
let playPos = 0;
let scrubTick = 0;
let selectedCard = null;
let selectedCardVersion = 0;
let lastHudFloor = -1;
let handButtons = new Map();
let battleMarks = { prospective: null, playhead: null, duration: 300 };
let scrubbingTimeline = false;
let statusMessage = '';
let battlePlaying = false;
let scrubbed = false;
let resumeAfterSelect = false;
let playability = new Map();
let playabilityLoaded = false;
let playabilityKey = '';
let playabilityToken = 0;
let playabilityCache = new Map();
let stepResources = null;
let advanceClock = 0;
let advanceInFlight = false;
let battleEpoch = 0;
let scrubRefreshTimer = 0;
let pendingSelection = null;
let cardInfoRenderedKey = '';
let cardInfoTipTerm = null;
let cardInfoTipPinned = false;
let cardInfoRepositionTimer = 0;

function defaultStatus() {
  if (!state) return '';
  if (state.over) {
    return `Battle over: ${state.winner === null ? 'draw' : `${state.names[state.winner]} wins`} (${state.reason})`;
  }
  if (Array.isArray(state.inCheck) && state.inCheck[state.playerSide]) {
    return 'You are in check. Scrub the timeline and place a card that gets you out of check; past ticks are allowed.';
  }
  if (state.phase === 'revision') {
    return 'Time has stopped. Scrub the timeline and place a card to revise the battle.';
  }
  return '';
}

function setStatus(text) {
  statusMessage = text || '';
  $('status').textContent = statusMessage || defaultStatus();
}

function updateButtons() {
  const toggle = $('playToggle');
  toggle.disabled = !state || busy;
  toggle.textContent = battlePlaying ? 'Pause' : 'Play';
  toggle.classList.toggle('paused', !battlePlaying);
  const handover = $('handover');
  handover.disabled = !state || busy || state.over;
  updateHand();
}

$('start').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  setStatus('');
  try {
    const request = { seed: Math.floor(Math.random() * 1_000_000) };
    if (chosenCharacter) request.character = chosenCharacter;
    else request.color = chosen;
    if (String(opponent).startsWith('named:')) request.opponentCharacter = String(opponent).slice('named:'.length);
    else request.opponent = opponent;
    const result = await engine.newBattle(request);
    if (result.error) {
      setStatus(result.error);
      return;
    }
    session = result.session;
    state = result.state;
    baseTops = Int16Array.from(state.terrain.tops);
    terrainApplied = 0;
    battleBoard.setTerrain(state.terrain);
    battleBoard.resetTerrain(baseTops);
    selectedCard = null;
    selectedCardVersion++;
    pendingSelection = null;
    clearPendingCardTaps();
    clearScrubRefresh();
    frames = null;
    battlePlaying = true;
    scrubbed = false;
    resumeAfterSelect = false;
    advanceClock = 0;
    advanceInFlight = false;
    battleEpoch++;
    playability = new Map();
    playabilityLoaded = false;
    playabilityKey = '';
    playabilityToken++;
    playabilityCache = new Map();
    stepResources = null;
    await refreshBattleFrames();
    playPos = clamp(state.now, 0, frames ? frames.length - 1 : state.now);
    scrubTick = playPos;
    applyBattleTerrainTo(scrubTick);
    await refreshPlayability(null);
    buildHand();
    buildBattleMarks();
    lastHudFloor = Math.floor(playPos);
    updateBattleHud();
    updateBattleScene();
    setStatus('');
    show('battle');
  } catch (error) {
    setStatus(`Could not start battle: ${error}`);
  } finally {
    busy = false;
    updateButtons();
  }
});

async function refreshBattleFrames() {
  const result = await engine.frames(session);
  if (result.error) throw new Error(result.error);
  frames = result.frames;
  stepResources = Array.isArray(result.resources) ? result.resources : null;
  playabilityCache = new Map();
  playabilityLoaded = false;
  playabilityToken++;
  battleBoard.resetTerrain(baseTops);
  terrainApplied = 0;
}

function applyBattleTerrainTo(tick) {
  if (!frames || !baseTops) return;
  const target = clamp(Math.floor(tick), 0, frames.length - 1);
  if (target === terrainApplied) return;
  if (target < terrainApplied) {
    battleBoard.resetTerrain(baseTops);
    terrainApplied = 0;
  }
  for (let t = terrainApplied + 1; t <= target; t++) {
    const diff = frames[t] && frames[t].terrainDiff;
    if (diff && diff.length > 0) battleBoard.applyTerrainDiff(diff);
  }
  terrainApplied = target;
}

function fighterCard(element, index, fighter, cachedStep = null) {
  if (!state || !fighter) return;
  const colour = state.colors[index];
  const name = state.names[index];
  const maxHealth = fighter.maxHealth || 300;
  const share = clamp((fighter.health / maxHealth) * 100, 0, 100);
  const extras = [];
  if (fighter.energy !== undefined) {
    const resourceBits = [`${fighter.energy}/${fighter.maxEnergy || fighter.energy} energy`];
    if (cachedStep) {
      resourceBits.push(`${cachedStep.mass} mass`);
      if (cachedStep.maxSoul) resourceBits.push(`${cachedStep.soul}/${cachedStep.maxSoul} soul`);
      if (cachedStep.maxChromaticMass) resourceBits.push(`${cachedStep.chromaticMass}/${cachedStep.maxChromaticMass} chromatic`);
      if (cachedStep.maxChroma) resourceBits.push(`${cachedStep.chroma}/${cachedStep.maxChroma} chroma`);
    }
    extras.push(resourceBits.join(' · '));
  }
  if (fighter.keyStat) extras.push(`key ${fighter.keyStat}`);
  if (fighter.vulnerability) extras.push(`vulnerability ${fighter.vulnerability}`);
  if (fighter.paradoxExposure) extras.push(`exposure ${fighter.paradoxExposure}`);
  if (fighter.entropyResistance) extras.push(`entropy ${fighter.entropyResistance}%`);
  if (fighter.maxHealthCutPermille) extras.push(`max health -${(fighter.maxHealthCutPermille / 10).toFixed(0)}%`);
  if (fighter.swordStacks) extras.push(`swords x${fighter.swordStacks}`);
  if (fighter.dashCount) extras.push(`dashes ${fighter.dashCount}`);
  const stats = extras.length > 0 ? `<div class="fighter-stats">${extras.join(' · ')}</div>` : '';
  element.innerHTML = `<div class="name" style="color:${HEX[colour]}">${name}${index === state.playerSide ? ' (you)' : ''}</div>
    <div>${fighter.health}/${maxHealth} hp</div>${stats}
    <div class="bar"><div style="width:${share}%;background:${HEX[colour]}"></div></div>`;
}

/** Key for the cached step status; timeline version + viewed tick. */
function playabilityKeyFor(tick = null) {
  const version = state ? (state.timelineVersion ?? 0) : 0;
  const t = tick === null || tick === undefined ? (state ? state.now : 0) : Math.floor(tick);
  return `${version}:${t}`;
}

/** Mark the asked tick changed; cached per-step status updates when quick result returns. */
function invalidatePlayability(tick = null) {
  const key = playabilityKeyFor(tick);
  if (playabilityKey === key) return;
  playabilityKey = key;
  updateHand();
}

/**
 * Read cheap provisional card statuses for one cached timeline step. This is
 * a single-step lookup on the engine's cached resource states: it never scans
 * ticks and never rebuilds the timeline.
 */
async function refreshPlayability(tick = null) {
  if (!session || !state) return;
  const key = playabilityKeyFor(tick);
  const cached = playabilityCache.get(key);
  if (cached) {
    playabilityKey = key;
    playability = new Map(Object.entries(cached));
    playabilityLoaded = true;
    updateHand();
    return;
  }
  if (playabilityKey !== key) {
    playabilityKey = key;
    updateHand();
  }
  const token = ++playabilityToken;
  try {
    const result = await engine.playable(session, tick === null || tick === undefined ? null : Math.floor(tick));
    if (token !== playabilityToken) return;
    if (result.error) {
      setStatus(result.error);
      return;
    }
    const cards = result.cards ?? {};
    playabilityCache.set(key, cards);
    playability = new Map(Object.entries(cards));
    playabilityLoaded = true;
    updateHand();
  } catch (error) {
    if (token === playabilityToken) setStatus(`Could not check playability: ${error}`);
  }
}

function cardStatus(card) {
  if (!card) return { playable: false, reason: 'unavailable' };
  if (!card.usable) return { playable: false, reason: card.reason ?? 'unavailable' };
  if (!playabilityLoaded) return { playable: false, reason: 'checking this tick…' };
  const info = playability.get(card.id);
  if (!info || !info.playable) return { playable: false, reason: info?.reason ?? 'not playable at this tick' };
  return { playable: true, reason: null };
}

const EFFECT_GLYPHS = {
  damage: '✦',
  heal: '✚',
  'drain-energy': '◐',
  'drain-mass': '◑',
  teleport: '➤',
  push: '»',
  mark: '◇',
  'summon-spire': '♜',
  'regen-cut': '⊖',
  conceal: '◌',
  turret: '♜',
  slow: '⧗',
  weaken: '↓',
  interrupt: '⊘',
  generate: '✹',
  transmute: '⇄',
  reflect: '⟲',
  'destroy-terrain': '◈',
  cripple: '✂',
  sinkhole: '◉',
  retarget: '↺',
  'harvest-chroma': '❖',
  'build-bridge': '═',
  'build-structure': '▣',
  'anti-chroma-field': '⊘',
  invulnerable: '⛨',
  'void-ward': '◎',
  'max-health-cut': '▼',
  'heal-cut': '✖',
  field: '◍',
  'reality-patch': '◈',
  construct: '♜',
  'paradox-strike': '⟁',
  'vulnerability-strike': '✸',
  'flaw-strike': '✹',
  'vulnerability-scan': '◎',
  'add-marker': '✦',
  lockdown: '⛓',
  'speed-damage': '➤',
  'teleport-random': '✧',
  'key-increment': '♜',
  'key-halve': '✂',
  'prune-mark': '⌛',
  'copy-passives': '⧉',
  'card-hook': '⚙',
  'resistance-damage': '☄',
  'max-cut-strike': '✷',
  unyielding: '∞',
  analyze: '🔍',
  'tower-shuffle': '🔀',
  'recall-shards': '◇',
};

function cardGlyph(card) {
  for (const effect of card.effectKinds ?? card.effects ?? []) {
    const kind = typeof effect === 'string' ? effect : effect && effect.kind;
    if (EFFECT_GLYPHS[kind]) return EFFECT_GLYPHS[kind];
  }
  return card.passive || card.passiveSpec ? '◉' : '◆';
}

function clearPendingCardTaps() {
  for (const entry of handButtons.values()) {
    if (entry.tapTimer) {
      clearTimeout(entry.tapTimer);
      entry.tapTimer = 0;
    }
    entry.lastTapAt = 0;
  }
}

function clearScrubRefresh() {
  if (scrubRefreshTimer) {
    clearTimeout(scrubRefreshTimer);
    scrubRefreshTimer = 0;
  }
}

function buildHand() {
  clearPendingCardTaps();
  const hand = $('hand');
  hand.innerHTML = '';
  handButtons = new Map();
  if (!state) return;
  const playerColour = state.colors[state.playerSide] ?? 'red';
  for (const card of state.hand) {
    const root = document.createElement('div');
    const cardColour = COLORS.includes(card.color) ? card.color : playerColour;
    root.className = `card colour-${cardColour}`;
    root.tabIndex = 0;
    if (typeof root.setAttribute === 'function') root.setAttribute('role', 'button');
    const energy = card.energyCost || 0;
    const metaParts = [];
    if (card.massCost) metaParts.push(`${card.massCost} mass`);
    metaParts.push(card.leadTicks ? `lead ${card.leadTicks}` : 'instant');
    if (card.rangeUnits) metaParts.push(`range ${card.rangeUnits}`);
    const meta = metaParts.join(' · ');
    root.innerHTML = `<div class="card-corner card-corner-top"><span class="card-cost">${energy}</span><span class="card-pip">◆</span></div>
      <div class="card-art"><span class="card-glyph">${cardGlyph(card)}</span></div>
      <div class="card-title">${escapeHtml(card.name)}</div>
      <div class="card-meta">${escapeHtml(meta)}</div>
      <div class="card-corner card-corner-bottom"><span class="card-cost">${energy}</span><span class="card-pip">◆</span></div>
      <div class="card-hint">↑ swipe / 2× tap</div>`;
    const entry = {
      root,
      card,
      lastTapAt: 0,
      tapTimer: 0,
      pointerId: null,
      startX: 0,
      startY: 0,
      swiping: false,
      swipeReady: false,
      suppressClickUntil: 0,
    };
    root.addEventListener('pointerdown', (event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      if (!state || state.over || busy) return;
      if (event && event.pointerType === 'mouse' && event.button > 0) return;
      entry.pointerId = event && event.pointerId !== undefined ? event.pointerId : 1;
      entry.startX = Number(event && event.clientX) || 0;
      entry.startY = Number(event && event.clientY) || 0;
      entry.swiping = false;
      entry.swipeReady = false;
    });
    root.addEventListener('pointermove', (event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      if (entry.pointerId === null) return;
      const pointerId = event && event.pointerId !== undefined ? event.pointerId : 1;
      if (pointerId !== entry.pointerId) return;
      const dx = (Number(event && event.clientX) || 0) - entry.startX;
      const dy = (Number(event && event.clientY) || 0) - entry.startY;
      if (!entry.swiping && dy <= -8 && Math.abs(dy) > Math.abs(dx) * 1.15) {
        entry.swiping = true;
        root.classList.add('swiping');
        try {
          if (typeof root.setPointerCapture === 'function') root.setPointerCapture(entry.pointerId);
        } catch (error) {
          /* ignore */
        }
      }
      if (entry.swiping) {
        if (dy <= -SWIPE_PLAY_PX && Math.abs(dy) > Math.abs(dx) * 1.05) {
          entry.swipeReady = true;
          root.classList.add('swipe-ready');
        } else {
          entry.swipeReady = false;
          root.classList.remove('swipe-ready');
        }
        if (dy > 0) {
          entry.swiping = false;
          entry.swipeReady = false;
          root.classList.remove('swiping', 'swipe-ready');
        }
        if (event && event.preventDefault) event.preventDefault();
      } else if (Math.hypot(dx, dy) > 10) {
        // A sideways drag scrolls the hand; it should not also count as a tap.
        entry.suppressClickUntil = performance.now() + 220;
      }
    });
    const endPointer = (event, cancelled) => {
      if (event && event.stopPropagation) event.stopPropagation();
      if (entry.pointerId === null) return;
      const pointerId = event && event.pointerId !== undefined ? event.pointerId : 1;
      if (pointerId !== entry.pointerId) return;
      const play = !cancelled && entry.swipeReady;
      entry.pointerId = null;
      entry.swiping = false;
      entry.swipeReady = false;
      root.classList.remove('swiping', 'swipe-ready');
      if (play) {
        entry.suppressClickUntil = performance.now() + 300;
        clearPendingCardTaps();
        void playCardByGesture(entry.card);
      }
    };
    root.addEventListener('pointerup', (event) => endPointer(event, false));
    root.addEventListener('pointercancel', (event) => endPointer(event, true));
    root.addEventListener('click', (event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      if (performance.now() < entry.suppressClickUntil) return;
      handleCardTap(entry);
    });
    root.addEventListener('keydown', (event) => {
      if (!event || (event.key !== 'Enter' && event.key !== ' ')) return;
      if (event.preventDefault) event.preventDefault();
      if (event.shiftKey) void playCardByGesture(entry.card);
      else void selectCard(entry.card);
    });
    hand.append(root);
    handButtons.set(card.id, entry);
  }
  updateHand();
}

function updateHand() {
  if (!state) {
    updateCardInfo();
    return;
  }
  for (const [id, entry] of handButtons) {
    const card = state.hand.find((candidate) => candidate.id === id) ?? entry.card;
    entry.card = card;
    const { playable, reason } = cardStatus(card);
    const selected = selectedCard === id;
    entry.root.classList.toggle('off', !playable);
    entry.root.classList.toggle('on', selected);
    entry.root.title = reason ?? `${card.name} — tap to preview, swipe up or double-tap to play`;
    if (typeof entry.root.setAttribute === 'function') {
      entry.root.setAttribute('aria-disabled', String(!playable || busy || Boolean(state.over)));
    }
  }
  updateCardInfo();
}

function handleCardTap(entry) {
  if (!state || busy) return;
  const card = state.hand.find((candidate) => candidate.id === entry.card.id) ?? entry.card;
  if (state.over) {
    // After the battle, a tap only inspects the card; there is nothing left to play.
    void selectCard(card);
    return;
  }
  const now = performance.now();
  if (entry.lastTapAt > 0 && now - entry.lastTapAt <= DOUBLE_TAP_MS) {
    entry.lastTapAt = 0;
    if (entry.tapTimer) {
      clearTimeout(entry.tapTimer);
      entry.tapTimer = 0;
    }
    void playCardByGesture(card);
    return;
  }
  entry.lastTapAt = now;
  if (entry.tapTimer) clearTimeout(entry.tapTimer);
  // A quick tap on another card supersedes an earlier pending single tap.
  for (const other of handButtons.values()) {
    if (other === entry) continue;
    if (other.tapTimer) {
      clearTimeout(other.tapTimer);
      other.tapTimer = 0;
    }
    other.lastTapAt = 0;
  }
  entry.tapTimer = setTimeout(() => {
    entry.tapTimer = 0;
    entry.lastTapAt = 0;
    if (!state || busy) return;
    const current = state.hand.find((candidate) => candidate.id === entry.card.id) ?? entry.card;
    void selectCard(current);
  }, DOUBLE_TAP_MS);
}

function hideInfoTip() {
  const tip = $('cardInfoTip');
  if (tip) tip.classList.add('hidden');
  cardInfoTipTerm = null;
  cardInfoTipPinned = false;
}

function showInfoTip(term, anchor, pinned) {
  const tip = $('cardInfoTip');
  if (!tip || !anchor) return;
  const help = TOOLTIPS[term];
  if (!help) return;
  tip.textContent = help;
  tip.classList.remove('hidden');
  cardInfoTipTerm = term;
  cardInfoTipPinned = Boolean(pinned);
  if (typeof anchor.getBoundingClientRect !== 'function' || typeof tip.getBoundingClientRect !== 'function') return;
  const rect = anchor.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const viewW = window.innerWidth || 360;
  const viewH = window.innerHeight || 640;
  const left = clamp(rect.left + rect.width / 2 - tipRect.width / 2, 8, Math.max(8, viewW - tipRect.width - 8));
  let top = rect.top - tipRect.height - 8;
  if (top < 8) top = rect.bottom + 8;
  top = clamp(top, 8, Math.max(8, viewH - tipRect.height - 8));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function bindInfoTerms(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  for (const trigger of root.querySelectorAll('[data-info-term]')) {
    const term = trigger.dataset && trigger.dataset.infoTerm ? trigger.dataset.infoTerm : trigger.getAttribute && trigger.getAttribute('data-info-term');
    if (!term) continue;
    trigger.addEventListener('click', (event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      if (event && event.preventDefault) event.preventDefault();
      const tip = $('cardInfoTip');
      const shown = tip && !tip.classList.contains('hidden') && cardInfoTipTerm === term;
      if (shown && cardInfoTipPinned) {
        hideInfoTip();
        return;
      }
      showInfoTip(term, trigger, true);
    });
    trigger.addEventListener('pointerenter', (event) => {
      if (event && event.pointerType === 'touch') return;
      if (cardInfoTipPinned && cardInfoTipTerm !== term) hideInfoTip();
      if (!cardInfoTipPinned || cardInfoTipTerm !== term) showInfoTip(term, trigger, cardInfoTipPinned && cardInfoTipTerm === term);
    });
    trigger.addEventListener('pointerleave', (event) => {
      if (event && event.pointerType === 'touch') return;
      if (!cardInfoTipPinned) hideInfoTip();
    });
    trigger.addEventListener('focus', () => {
      if (!cardInfoTipPinned) showInfoTip(term, trigger, false);
    });
    trigger.addEventListener('blur', () => {
      if (!cardInfoTipPinned) hideInfoTip();
    });
  }
}

function renderInfoSegment(segment) {
  if (segment === null || segment === undefined) return '';
  if (typeof segment === 'string') return escapeHtml(segment);
  const text = escapeHtml(segment.text ?? '');
  if (segment.term) return `<button type="button" class="info-term" data-info-term="${escapeHtml(segment.term)}">${text}</button>`;
  return text;
}

function renderInfoValue(value) {
  if (Array.isArray(value)) return value.map(renderInfoSegment).join('');
  return renderInfoSegment(value);
}

function renderInfoEntry(entry) {
  const label = entry.term
    ? `<button type="button" class="info-term" data-info-term="${escapeHtml(entry.term)}">${escapeHtml(entry.label)}</button>`
    : escapeHtml(entry.label);
  const value = renderInfoValue(entry.value);
  return `<div class="info-row"><span class="info-label">${label}</span>${value ? `<span class="info-value">${value}</span>` : ''}</div>`;
}

function capitalizeLabel(text) {
  const value = String(text ?? '');
  return value ? value[0].toUpperCase() + value.slice(1) : '';
}

function renderCardInfo(card) {
  const head = $('cardInfoHead');
  const body = $('cardInfoBody');
  if (!head || !body) return;
  const info = describeCard(card);
  const accent = HEX[info.colour] ?? '#8f9bf0';
  const metaParts = [];
  if (info.rarity) metaParts.push(escapeHtml(capitalizeLabel(info.rarity)));
  metaParts.push(escapeHtml(info.kindLabel));
  metaParts.push(`<button type="button" class="info-term info-meta-term" data-info-term="level">level ${escapeHtml(info.level)}</button>`);
  if (info.displayLevel !== info.level) metaParts.push(escapeHtml(`effects at level ${info.displayLevel}`));
  head.innerHTML = `<div class="card-info-title-row"><span class="card-info-pip" style="color:${accent}">◆</span><span class="card-info-name">${escapeHtml(info.name)}</span></div>
    <div class="card-info-sub">${metaParts.join(' · ')}</div>`;
  let html = '';
  for (const section of info.sections) {
    const rows = section.entries.map(renderInfoEntry).join('');
    html += `<section class="info-section" aria-label="${escapeHtml(section.title)}"><h3 class="info-section-title">${escapeHtml(section.title)}</h3>${rows}</section>`;
  }
  body.innerHTML = html;
  body.scrollTop = 0;
  bindInfoTerms(head);
  bindInfoTerms(body);
}

function updateCardInfoStatus(card) {
  const element = $('cardInfoStatus');
  if (!element) return;
  if (!card) {
    element.textContent = '';
    element.className = 'card-info-status hidden';
    return;
  }
  const status = cardStatus(card);
  let text = '';
  let tone = 'warn';
  if (!card.usable) {
    if (card.reason === 'crippled') text = 'Crippled: this card is disabled for the rest of the battle.';
    else if (card.reason === 'used') text = 'Used up: this card has already been played this battle.';
    else if (card.reason === 'locked') text = `Locked: unlocks at level ${card.lockedUntilLevel ?? card.previewLevel ?? '?'}.`;
    else text = status.reason || 'Unavailable.';
  } else if (state && state.over) {
    text = 'Battle over — this card can no longer be played.';
  } else if (!playabilityLoaded) {
    text = 'Checking this tick…';
  } else if (!status.playable) {
    const where = scrubbed ? ` at tick ${scrubTick}` : ' right now';
    text = status.reason ? `Not playable${where}: ${status.reason}. Scrub the timeline to another tick.` : `Not playable${where}.`;
  } else {
    tone = 'ok';
    text = `Ready to play${scrubbed ? ` at tick ${scrubTick}` : ''} — swipe up or double-tap this card.`;
  }
  element.textContent = text;
  element.className = `card-info-status ${tone}`;
}

function positionCardInfo() {
  if (!state || !selectedCard) return;
  const info = $('cardInfo');
  const shell = $('battleShell');
  const entry = handButtons.get(selectedCard);
  const cardElement = entry && entry.root;
  if (!info || !shell || !cardElement) return;
  if (typeof shell.getBoundingClientRect !== 'function' || typeof cardElement.getBoundingClientRect !== 'function') return;
  const shellRect = shell.getBoundingClientRect();
  const cardRect = cardElement.getBoundingClientRect();
  if (!shellRect.width || !shellRect.height) return;
  const width = Math.min(340, Math.max(120, shellRect.width - 16));
  info.style.width = `${Math.round(width)}px`;
  const cardCenter = cardRect.left - shellRect.left + cardRect.width / 2;
  const maxLeft = Math.max(8, shellRect.width - width - 8);
  // Keep clear of the floating menu button when there is room.
  const minLeft = maxLeft >= 64 ? 64 : 8;
  const left = clamp(cardCenter - width / 2, minLeft, Math.max(minLeft, maxLeft));
  info.style.left = `${Math.round(left)}px`;
  const gap = 10;
  const cardTop = cardRect.top - shellRect.top;
  const availableAbove = cardTop - gap - 8;
  if (availableAbove >= 48) {
    info.style.maxHeight = `${Math.round(Math.min(440, availableAbove))}px`;
    info.style.bottom = `${Math.round(shellRect.height - cardTop + gap)}px`;
  } else {
    // Extremely short viewport: pin inside the viewport so the popup stays reachable.
    info.style.maxHeight = `${Math.round(Math.min(440, Math.max(96, shellRect.height - 16)))}px`;
    info.style.bottom = '8px';
  }
  info.style.top = 'auto';
}

function scheduleCardInfoReposition() {
  if (cardInfoRepositionTimer) clearTimeout(cardInfoRepositionTimer);
  cardInfoRepositionTimer = setTimeout(() => {
    cardInfoRepositionTimer = 0;
    if (state && selectedCard) positionCardInfo();
  }, 230);
}

function updateCardInfo() {
  const info = $('cardInfo');
  if (!info) return;
  const card = state && selectedCard ? state.hand.find((candidate) => candidate.id === selectedCard) : null;
  const menuOpen = menuPanel && !menuPanel.classList.contains('hidden');
  if (!card || activeView !== 'battle' || menuOpen) {
    info.classList.add('hidden');
    if (cardInfoRenderedKey || cardInfoTipTerm) hideInfoTip();
    cardInfoRenderedKey = '';
    if (cardInfoRepositionTimer) {
      clearTimeout(cardInfoRepositionTimer);
      cardInfoRepositionTimer = 0;
    }
    return;
  }
  const key = `${battleEpoch}|${card.id}|${card.level ?? 1}|${card.previewLevel ?? ''}|${card.lockedUntilLevel ?? ''}|${
    card.weakUntilLevel ? `${card.weakUntilLevel.level}:${card.weakUntilLevel.permille}` : ''
  }|${card.usable}|${card.reason ?? ''}`;
  if (cardInfoRenderedKey !== key) {
    cardInfoRenderedKey = key;
    hideInfoTip();
    renderCardInfo(card);
  }
  info.classList.remove('hidden');
  updateCardInfoStatus(card);
  positionCardInfo();
  scheduleCardInfoReposition();
}

const cardInfoElement = $('cardInfo');
if (cardInfoElement) {
  cardInfoElement.addEventListener('pointerdown', (event) => {
    if (event && event.stopPropagation) event.stopPropagation();
  });
}
const cardInfoCloseElement = $('cardInfoClose');
if (cardInfoCloseElement) {
  cardInfoCloseElement.addEventListener('click', (event) => {
    if (event && event.stopPropagation) event.stopPropagation();
    if (event && event.preventDefault) event.preventDefault();
    hideInfoTip();
    if (selectedCard) cancelSelection(true);
  });
}
$('hand').addEventListener('scroll', () => {
  if (selectedCard) positionCardInfo();
});
window.addEventListener('resize', () => {
  if (selectedCard) {
    positionCardInfo();
    if (cardInfoTipTerm) hideInfoTip();
  }
});
if (typeof document.addEventListener === 'function') {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!cardInfoTipTerm) return;
      const target = event.target;
      const trigger =
        target && typeof target.closest === 'function'
          ? target.closest('[data-info-term]')
          : target && target.dataset && target.dataset.infoTerm
            ? target
            : null;
      if (!trigger) {
        hideInfoTip();
        return;
      }
      const term = trigger.getAttribute ? trigger.getAttribute('data-info-term') : trigger.dataset && trigger.dataset.infoTerm;
      if (term !== cardInfoTipTerm) hideInfoTip();
    },
    true,
  );
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menuPanel.classList.contains('hidden')) return;
    if (cardInfoTipTerm) {
      hideInfoTip();
      return;
    }
    if (selectedCard) cancelSelection(true);
  });
}

function resetViewToNow() {
  clearScrubRefresh();
  scrubbed = false;
  const last = frames ? frames.length - 1 : state.now;
  scrubTick = clamp(state.now, 0, last);
  playPos = scrubTick;
  applyBattleTerrainTo(scrubTick);
  lastHudFloor = scrubTick;
  updateBattleHud();
  updateBattleScene();
  updateProspective();
  updatePlayhead();
  void refreshPlayability(null);
}

function cancelSelection(resume) {
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  setStatus('');
  const shouldResume = resume && resumeAfterSelect;
  resumeAfterSelect = false;
  if (shouldResume && state && !state.over && state.phase === 'live') {
    battlePlaying = true;
    resetViewToNow();
  }
  updateHand();
  updateButtons();
}

/** Select a card (or cancel the current selection) and return whether it is selected afterwards. */
function selectCard(card) {
  const promise = runSelectCard(card);
  pendingSelection = { cardId: card.id, promise };
  const clear = () => {
    if (pendingSelection && pendingSelection.promise === promise) pendingSelection = null;
  };
  promise.then(clear, clear);
  return promise;
}

async function runSelectCard(card) {
  if (!state || busy) return false;
  const version = ++selectedCardVersion;
  if (selectedCard === card.id) {
    cancelSelection(true);
    return false;
  }
  selectedCard = card.id;
  if (!state.over && battlePlaying) {
    resumeAfterSelect = true;
    battlePlaying = false;
    advanceClock = 0;
    clearScrubRefresh();
    updateButtons();
  }
  updateHand();
  updateProspective();
  if (state.over && card.usable) {
    setStatus('');
    updateHand();
    return selectedCard === card.id;
  }
  if (!card.usable) {
    const reason =
      card.reason === 'locked'
        ? `This card unlocks at level ${card.lockedUntilLevel ?? card.previewLevel ?? '?'}.`
        : card.reason === 'used'
          ? 'This card has been used.'
          : card.reason === 'crippled'
            ? 'This card is crippled.'
            : (card.reason ?? 'This card is unavailable.');
    setStatus(reason);
    updateHand();
    return false;
  }
  // Selecting never searches for a playable step and never scrubs the
  // timeline for the player. The hand shows cheap status for the tick the
  // player is looking at; scrub to any tick and the status updates there.
  const tick = scrubbed ? scrubTick : null;
  await refreshPlayability(tick);
  if (version !== selectedCardVersion) return false;
  const here = cardStatus(card);
  setStatus(here.playable ? '' : (here.reason ? `Not playable at this tick: ${here.reason}. Scrub to another tick.` : 'Not playable at this tick.'));
  updateHand();
  return selectedCard === card.id;
}

function buildBattleMarks() {
  if (!state) return;
  const container = $('timelineMarks');
  container.innerHTML = '';
  const duration = state.durationTicks || 300;
  const playerSide = state.playerSide ?? 0;
  const foeSide = 1 - playerSide;
  // The player's track sits above the timeline rail and the opponent's below.
  const above = document.createElement('div');
  above.className = 'timeline-lane above';
  const below = document.createElement('div');
  below.className = 'timeline-lane below';
  const rail = document.createElement('div');
  rail.className = 'timeline-rail';
  container.append(above, rail, below);
  for (const placed of state.timeline) {
    if (placed.cardId === null) continue;
    const lane = placed.owner === playerSide ? above : below;
    const colour = HEX[state.colors[placed.owner]] ?? '#888';
    const lead = placed.leadTicks ?? 0;
    if (lead > 0) {
      const start = Math.max(0, placed.tick - lead);
      const bar = document.createElement('div');
      bar.className = 'lead';
      bar.style.left = `${(start / duration) * 100}%`;
      bar.style.width = `${((placed.tick - start) / duration) * 100}%`;
      bar.style.background = colour;
      bar.title = `${placed.name}: lead ${start} -> ${placed.tick}`;
      lane.append(bar);
    }
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.style.left = `${(placed.tick / duration) * 100}%`;
    mark.style.background = colour;
    mark.title = `${placed.name} @ ${placed.tick}`;
    lane.append(mark);
  }
  // A placed card's lead interval is [tick - lead, tick]; the same interval
  // is shown prospectively for the card currently selected.
  const prospective = document.createElement('div');
  prospective.className = 'lead prospective';
  prospective.style.display = 'none';
  above.append(prospective);
  const playhead = document.createElement('div');
  playhead.className = 'playhead';
  container.append(playhead);
  const aboveLegend = $('legendAbove');
  const belowLegend = $('legendBelow');
  if (aboveLegend) {
    aboveLegend.textContent = `${state.names?.[playerSide] ?? 'You'} (you)`;
    aboveLegend.style.color = HEX[state.colors?.[playerSide]] ?? '';
  }
  if (belowLegend) {
    belowLegend.textContent = state.names?.[foeSide] ?? 'Opponent';
    belowLegend.style.color = HEX[state.colors?.[foeSide]] ?? '';
  }
  battleMarks = { prospective, playhead, duration };
  updateProspective();
  updatePlayhead();
}
function updateProspective() {
  const bar = battleMarks.prospective;
  if (!bar) return;
  if (!selectedCard || !state || !frames) {
    bar.style.display = 'none';
    return;
  }
  const card = state.hand.find((candidate) => candidate.id === selectedCard);
  if (!card) {
    bar.style.display = 'none';
    return;
  }
  const lead = card.leadTicks || 0;
  if (lead <= 0 || scrubTick <= 0) {
    bar.style.display = 'none';
    return;
  }
  const start = Math.max(0, scrubTick - lead);
  const duration = battleMarks.duration || 300;
  bar.style.display = 'block';
  bar.style.left = `${(start / duration) * 100}%`;
  bar.style.width = `${((scrubTick - start) / duration) * 100}%`;
  bar.title = `lead interval ${start} -> ${scrubTick}`;
}

function updatePlayhead() {
  if (!battleMarks.playhead || !frames || frames.length === 0) return;
  const last = Math.max(1, frames.length - 1);
  battleMarks.playhead.style.left = `${(clamp(playPos, 0, last) / last) * 100}%`;
}

/** Move the viewed tick. `refreshMode` chooses when card playability is rechecked. */
function scrubToPosition(pos, refreshMode = 'now', clearMessage = true) {
  if (!frames || !state || frames.length === 0) return;
  const last = frames.length - 1;
  const next = clamp(Number(pos) || 0, 0, last);
  const floor = clamp(Math.floor(next), 0, last);
  playPos = next;
  scrubTick = floor;
  scrubbed = true;
  battlePlaying = false;
  advanceClock = 0;
  applyBattleTerrainTo(floor);
  lastHudFloor = floor;
  if (clearMessage) setStatus('');
  updateBattleHud();
  updateBattleScene();
  updateProspective();
  updatePlayhead();
  updateButtons();
  if (refreshMode === 'now') {
    clearScrubRefresh();
    void refreshPlayability(scrubTick);
  } else if (refreshMode === 'delay') {
    // Coalesce rapid orbit scrubbing; the engine returns the cached step
    // status in one cheap lookup, with no timeline trial or tick scan.
    invalidatePlayability(scrubTick);
    clearScrubRefresh();
    scrubRefreshTimer = setTimeout(() => {
      scrubRefreshTimer = 0;
      if (!state || !frames) return;
      if (scrubbed && scrubTick === floor) void refreshPlayability(floor);
    }, 45);
  }
}

/** While paused, turning the view clockwise moves forward and counterclockwise rewinds. */
function handleBattleOrbit(yawDelta) {
  if (activeView !== 'battle' || !state || !frames || frames.length === 0) return;
  if (battlePlaying || busy) return;
  if (!yawDelta) return;
  const last = frames.length - 1;
  const clockwise = -yawDelta;
  const next = clamp(playPos + clockwise * ROTATE_SCRUB_TICKS_PER_RADIAN, 0, last);
  if (next === playPos) return;
  scrubToPosition(next, 'delay', true);
}

function updateBattleHud() {
  if (!state) return;
  const len = frames ? frames.length : 1;
  const floor = clamp(Math.floor(playPos), 0, len - 1);
  const frame = frames ? frames[floor] : null;
  const shown = frame ?? state;
  const cached = stepResources && stepResources[floor] ? stepResources[floor] : null;
  const shownFighters = cached
    ? shown.fighters.map((fighter, index) => ({ ...fighter, ...cached.fighters[index] }))
    : shown.fighters;
  $('clock').textContent = `${frame ? frame.tick : state.now} (now ${state.now})`;
  fighterCard($('fighter0'), 0, shownFighters[0], cached ? cached.fighters[0] : null);
  fighterCard($('fighter1'), 1, shownFighters[1], cached ? cached.fighters[1] : null);
  const timeline = $('timeline');
  timeline.max = String(Math.max(0, frames ? frames.length - 1 : state.durationTicks));
  if (!scrubbingTimeline) timeline.value = String(scrubTick);
  $('placeTick').textContent = String(scrubTick);
  updateButtons();
  const status = $('status');
  const text = statusMessage || defaultStatus();
  if (status.textContent !== text) status.textContent = text;
}

/** Reach of the selected card for place mode, around the player's fighter. */
function selectedRange() {
  if (!selectedCard || !state) return null;
  const card = state.hand.find((candidate) => candidate.id === selectedCard);
  if (!card || card.rangeUnits === null || card.rangeUnits === undefined) return null;
  return { owner: state.playerSide, units: card.rangeUnits, color: state.colors[state.playerSide] };
}

/** Resolved-card flashes from this frame and the previous one, with age in ticks. */
function collectBursts(frames, index, alpha) {
  const bursts = [];
  const current = frames[index];
  if (current && current.resolved) for (const event of current.resolved) bursts.push({ event, age: alpha });
  const previous = frames[index - 1];
  if (previous && previous.resolved) for (const event of previous.resolved) bursts.push({ event, age: 1 + alpha });
  return bursts;
}

function updateBattleScene() {
  if (!state || !frames || frames.length === 0) return;
  const last = frames.length - 1;
  const pos = clamp(playPos, 0, last);
  let index = Math.floor(pos);
  if (index >= last) index = last;
  const frac = index < last ? clamp(pos - index, 0, 1) : 0;
  const frame = frames[index];
  const nextFrame = frac > 0 || Math.abs(pos - index) > 0 ? frames[index + 1] ?? null : null;
  const alpha = index < last ? clamp(pos - index, 0, 1) : 0;
  battleBoard.setScene({
    colors: state.colors,
    names: state.names,
    frame,
    nextFrame: frame ? nextFrame : null,
    alpha,
    playerSide: state.playerSide,
    bursts: collectBursts(frames, index, alpha),
    range: selectedRange(),
  });
}

async function afterStateChange(newState, resume = false) {
  battleEpoch++;
  state = newState;
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  clearPendingCardTaps();
  clearScrubRefresh();
  statusMessage = '';
  resumeAfterSelect = false;
  scrubbed = false;
  battlePlaying = resume;
  advanceClock = 0;
  await refreshBattleFrames();
  const last = frames ? frames.length - 1 : state.now;
  playPos = clamp(state.now, 0, last);
  scrubTick = playPos;
  applyBattleTerrainTo(scrubTick);
  playability = new Map();
  playabilityLoaded = false;
  playabilityKey = '';
  playabilityToken++;
  await refreshPlayability(null);
  buildHand();
  buildBattleMarks();
  lastHudFloor = Math.floor(playPos);
  updateBattleHud();
  updateBattleScene();
  updatePlayhead();
  setStatus('');
  updateButtons();
}

async function applyRealtimeState(newState, epoch) {
  if (epoch !== battleEpoch || !state) return;
  const oldVersion = state.timelineVersion;
  state = newState;
  const timelineChanged = state.timelineVersion !== oldVersion;
  if (timelineChanged) {
    await refreshBattleFrames();
    if (epoch !== battleEpoch) return;
    buildBattleMarks();
    const floor = clamp(Math.floor(playPos), 0, frames ? frames.length - 1 : state.now);
    applyBattleTerrainTo(floor);
    lastHudFloor = floor;
  }
  if (state.over || state.phase !== 'live') scrubbed = false;
  updateHand();
  updateBattleHud();
  updateBattleScene();
  updatePlayhead();
  if (scrubbed || selectedCard) {
    if (timelineChanged || !playabilityLoaded) void refreshPlayability(scrubbed ? scrubTick : null);
  } else if (state.phase === 'live' && !state.over) {
    void refreshPlayability(null);
  }
  if (timelineChanged) updateHand();
  updateButtons();
}

async function autoAdvance() {
  if (advanceInFlight || !session || !state || busy) return;
  if (!battlePlaying || selectedCard || scrubbed || state.phase !== 'live' || state.over) return;
  const epoch = battleEpoch;
  advanceInFlight = true;
  try {
    const result = await engine.advance(session);
    if (epoch !== battleEpoch) return;
    if (result.error) {
      setStatus(result.error);
      battlePlaying = false;
      updateButtons();
      return;
    }
    await applyRealtimeState(result.state, epoch);
  } catch (error) {
    if (epoch === battleEpoch) {
      setStatus(`Advance failed: ${error}`);
      battlePlaying = false;
      updateButtons();
    }
  } finally {
    advanceInFlight = false;
  }
}

async function playSelectedCard() {
  if (busy || !state || state.over) return;
  if (!selectedCard) {
    setStatus('Pick a card first.');
    return;
  }
  const cardId = selectedCard;
  const tick = scrubTick;
  const resume = resumeAfterSelect;
  resumeAfterSelect = false;
  busy = true;
  battleEpoch++;
  updateButtons();
  setStatus('Playing…');
  try {
    const result = await engine.place(session, cardId, tick);
    if (result.error) {
      setStatus(result.error);
      await refreshPlayability(scrubbed ? tick : null);
      return;
    }
    await afterStateChange(result.state, resume);
  } catch (error) {
    setStatus(`Play failed: ${error}`);
  } finally {
    busy = false;
    updateButtons();
  }
}

/** Play a card by up-swipe or fast double tap: prepare it, then place it. */
async function playCardByGesture(card) {
  if (!state || state.over || busy || !card) return;
  const cardId = card.id;
  if (pendingSelection && pendingSelection.cardId === cardId) {
    await pendingSelection.promise;
  } else if (selectedCard !== cardId) {
    const selected = await selectCard(card);
    if (!selected) return;
  }
  if (!state || state.over || busy || selectedCard !== cardId) return;
  if (pendingSelection && pendingSelection.cardId === cardId) {
    await pendingSelection.promise;
    if (selectedCard !== cardId) return;
  }
  // Let the engine's place() answer with the exact rule when a card is tried;
  // the cached step status is only a visual preview and may be provisional.
  await playSelectedCard();
}

$('timeline').addEventListener('pointerdown', () => {
  scrubbingTimeline = true;
});
window.addEventListener('pointerup', () => {
  scrubbingTimeline = false;
});
$('timeline').addEventListener('input', (event) => {
  if (!frames || !state) return;
  scrubToPosition(Number(event.target.value), 'now', true);
});

$('handover').addEventListener('click', async () => {
  if (busy || !state || state.over) return;
  busy = true;
  battleEpoch++;
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  clearPendingCardTaps();
  clearScrubRefresh();
  resumeAfterSelect = false;
  battlePlaying = false;
  advanceClock = 0;
  updateButtons();
  setStatus('Handing the timeline to the bot…');
  const epoch = battleEpoch;
  try {
    const result = await engine.handover(session);
    if (epoch !== battleEpoch) return;
    if (result.error) {
      setStatus(result.error);
      await refreshPlayability(scrubbed ? scrubTick : null);
      return;
    }
    await afterStateChange(result.state, false);
    if (state && state.over && frames && frames.length > 0) {
      const range = battleLoopRange();
      playPos = clamp(range.end, 0, frames.length - 1);
      scrubTick = Math.floor(playPos);
      applyBattleTerrainTo(scrubTick);
      lastHudFloor = scrubTick;
      updateBattleHud();
      updateBattleScene();
      updatePlayhead();
    }
  } catch (error) {
    if (epoch === battleEpoch) setStatus(`Handover failed: ${error}`);
  } finally {
    busy = false;
    updateButtons();
  }
});

$('playToggle').addEventListener('click', () => {
  if (busy || !state) return;
  clearPendingCardTaps();
  clearScrubRefresh();
  if (selectedCard) {
    selectedCard = null;
    selectedCardVersion++;
    pendingSelection = null;
    resumeAfterSelect = false;
  }
  if (battlePlaying) {
    battlePlaying = false;
    advanceClock = 0;
    updateButtons();
    return;
  }
  battlePlaying = true;
  resetViewToNow();
  updateButtons();
});

/* --------------------------------------------------------------- replay --- */

let replay = null;
let replayFrame = 0;
let replayPos = 0;
let playing = false;
let replayBaseTops = null;
let replayTerrainFrame = 0;
let replayPlayhead = null;

async function loadReplayFiles() {
  let result = { files: [] };
  try {
    result = await listReplays();
  } catch (error) {
    result = { files: [] };
  }
  const select = $('replayFiles');
  select.innerHTML = '';
  const files = Array.isArray(result.files) ? result.files : [];
  if (files.length === 0) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No bundled replays';
    select.append(option);
    return;
  }
  for (const file of files) {
    const option = document.createElement('option');
    option.value = file.path;
    option.textContent = `${file.path} (${Math.round(file.size / 1024)} KB)`;
    select.append(option);
  }
  const preferred = files.find((file) => file.path.includes('full-004/battles.jsonl')) ?? files[0];
  if (preferred) select.value = preferred.path;
}

$('loadReplay').addEventListener('click', async () => {
  const file = $('replayFiles').value;
  const index = Number($('replayIndex').value) || 0;
  try {
    const result = await loadReplayFile(file, index);
    if (result.error) {
      $('beats').innerHTML = `<li>${result.error}</li>`;
      return;
    }
    replay = result;
    replayFrame = 0;
    replayPos = 0;
    stopReplayPlayback();
    replayBaseTops = result.terrain ? Int16Array.from(result.terrain.tops) : null;
    if (result.terrain) {
      replayBoard.setTerrain(result.terrain);
      replayBoard.resetTerrain(replayBaseTops);
    }
    replayTerrainFrame = 0;
    applyReplayTerrain(0);
    $('replayScrub').max = String(Math.max(0, result.frames.length - 1));
    $('replayScrub').value = '0';
    buildReplayMarks();
    updateReplayHud();
    updateReplayScene();
  } catch (error) {
    $('beats').innerHTML = `<li>Replay failed: ${error}</li>`;
  }
});

function applyReplayTerrain(frame) {
  if (!replay || !replay.frames || !replayBaseTops) return;
  const target = clamp(frame, 0, replay.frames.length - 1);
  if (replayTerrainFrame < 0 || target < replayTerrainFrame) {
    replayBoard.resetTerrain(replayBaseTops);
    replayTerrainFrame = 0;
  }
  for (let t = replayTerrainFrame + 1; t <= target; t++) {
    const diff = replay.frames[t] && replay.frames[t].terrainDiff;
    if (diff && diff.length > 0) replayBoard.applyTerrainDiff(diff);
  }
  replayTerrainFrame = target;
}

function replayColours() {
  return [colourOf(replay.summary.attacker?.key), colourOf(replay.summary.defender?.key)];
}

function replayNames() {
  return [replay.summary.attacker?.label, replay.summary.defender?.label];
}

function buildReplayMarks() {
  if (!replay) return;
  const container = $('replayMarks');
  container.innerHTML = '';
  const duration = Math.max(1, replay.frames.length - 1);
  const colours = replayColours();
  for (const placed of replay.timeline ?? []) {
    if (placed.cardId === null) continue;
    const colour = HEX[colours[placed.owner]] ?? '#888';
    const spec = replay.cards ? replay.cards[placed.cardId] : null;
    const lead = placed.leadTicks ?? spec?.leadTicks ?? 0;
    if (lead > 0) {
      const start = Math.max(0, placed.tick - lead);
      const bar = document.createElement('div');
      bar.className = 'lead';
      bar.style.left = `${(start / duration) * 100}%`;
      bar.style.width = `${((placed.tick - start) / duration) * 100}%`;
      bar.style.background = colour;
      bar.title = `${spec?.name ?? placed.cardId}: lead ${start} -> ${placed.tick}`;
      container.append(bar);
    }
    const span = document.createElement('span');
    span.style.left = `${(placed.tick / duration) * 100}%`;
    span.style.background = colour;
    span.title = `${spec?.name ?? placed.cardId} @ ${placed.tick}`;
    container.append(span);
  }
  replayPlayhead = document.createElement('div');
  replayPlayhead.className = 'playhead';
  container.append(replayPlayhead);
  updateReplayPlayhead();
}

function updateReplayPlayhead() {
  if (!replayPlayhead || !replay) return;
  const last = Math.max(1, replay.frames.length - 1);
  replayPlayhead.style.left = `${(clamp(replayPos, 0, last) / last) * 100}%`;
}

function updateReplayHud() {
  if (!replay) return;
  const current = replay.frames[replayFrame];
  if (!current) return;
  const colours = replayColours();
  const names = replayNames();
  $('replayClock').textContent = String(replayFrame);
  for (const [index, id] of [[0, 'replay0'], [1, 'replay1']]) {
    const fighter = current.fighters[index];
    const element = $(id);
    const maxHealth = fighter.maxHealth || 300;
    const share = clamp((fighter.health / maxHealth) * 100, 0, 100);
    element.innerHTML = `<div class="name" style="color:${HEX[colours[index]]}">${names[index]}</div>
      <div>${fighter.health}/${maxHealth} hp</div>
      <div class="bar"><div style="width:${share}%;background:${HEX[colours[index]]}"></div></div>`;
  }
  updateReplayBeats();
}

function updateReplayBeats() {
  if (!replay) return;
  const beats = $('beats');
  const names = replayNames();
  const atTick = (replay.outcomes ?? []).filter((outcome) => outcome.tick === replayFrame);
  const placed = (replay.timeline ?? []).filter((entry) => entry.tick === replayFrame && entry.cardId !== null);
  let html = '';
  for (const entry of placed) {
    const name = replay.cards?.[entry.cardId]?.name ?? entry.cardId;
    html += `<li><strong>t${replayFrame}</strong> ${names[entry.owner]} places ${name}</li>`;
  }
  for (const outcome of atTick) {
    const entry = outcome.seq >= 0 ? (replay.timeline ?? []).find((candidate) => candidate.seq === outcome.seq) : null;
    const name = entry && entry.cardId ? (replay.cards?.[entry.cardId]?.name ?? entry.cardId) : 'burn';
    const detail =
      outcome.result === 'resolved'
        ? `${outcome.damage ?? 0} damage`
        : `fizzled${outcome.cause ? ` (${outcome.cause})` : ''}`;
    html += `<li><strong>t${replayFrame}</strong> ${names[outcome.owner]} ${name}: ${detail}${outcome.paradox ? ' · paradox' : ''}</li>`;
  }
  beats.innerHTML = html || `<li>t${replayFrame}: nothing happens</li>`;
}

function updateReplayScene() {
  if (!replay) return;
  const current = replay.frames[replayFrame];
  if (!current) return;
  replayBoard.setScene({
    colors: replayColours(),
    names: replayNames(),
    frame: current,
    nextFrame: null,
    alpha: 0,
    playerSide: -1,
    bursts: collectBursts(replay.frames, replayFrame, 0),
  });
}

function setReplayFrame(next) {
  if (!replay) return;
  replayFrame = clamp(next, 0, replay.frames.length - 1);
  replayPos = replayFrame;
  applyReplayTerrain(replayFrame);
  $('replayScrub').value = String(replayFrame);
  updateReplayHud();
  updateReplayScene();
}

function stopReplayPlayback() {
  playing = false;
  $('playPause').textContent = 'Play';
}

$('replayScrub').addEventListener('input', (event) => {
  stopReplayPlayback();
  setReplayFrame(Number(event.target.value));
});
$('stepBack').addEventListener('click', () => {
  if (!replay) return;
  stopReplayPlayback();
  setReplayFrame(replayFrame - 1);
});
$('stepForward').addEventListener('click', () => {
  if (!replay) return;
  stopReplayPlayback();
  setReplayFrame(replayFrame + 1);
});
$('playPause').addEventListener('click', () => {
  if (!replay) return;
  if (playing) {
    stopReplayPlayback();
    return;
  }
  const last = replay.frames.length - 1;
  if (replayFrame >= last) setReplayFrame(0);
  replayPos = replayFrame;
  playing = true;
  $('playPause').textContent = 'Pause';
});

/* ----------------------------------------------------------- main loop --- */

/** When a check or checkmate is on the board, loop only across the played cards. */
function battleLoopRange() {
  const last = frames ? frames.length - 1 : 0;
  if (!state) return { start: 0, end: last };
  const checkmate = state.over && state.reason === 'checkmate';
  const checked =
    checkmate || (Array.isArray(state.inCheck) && state.inCheck.some(Boolean));
  if (!checked) return { start: 0, end: last };

  let start = 0;
  let end = last;
  if (Array.isArray(state.timeline)) {
    const played = state.timeline.filter((entry) => entry.cardId !== null);
    if (played.length > 0) {
      let first = last;
      let lastPlayed = 0;
      for (const entry of played) {
        const lead = entry.leadTicks || 0;
        first = Math.min(first, Math.max(0, entry.tick - lead));
        lastPlayed = Math.max(lastPlayed, entry.tick);
      }
      start = clamp(first, 0, last);
      end = clamp(lastPlayed, start, last);
    }
  }
  if (checkmate) {
    // After checkmate, stop at the last step where both fighters are still living.
    let living = last;
    while (living > 0) {
      const fighters = frames && frames[living] ? frames[living].fighters : null;
      if (!Array.isArray(fighters) || fighters.length === 0) break;
      if (fighters.every((fighter) => !fighter.dead && (fighter.health === undefined || fighter.health > 0))) break;
      living -= 1;
    }
    end = living;
    start = Math.min(start, end);
  }
  return { start, end };
}


let lastRaf = performance.now();

function tickLoop(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastRaf) / 1000));
  lastRaf = now;
  if (activeView === 'battle' && state && frames && frames.length > 0) {
    const inCheck = Array.isArray(state.inCheck) && state.inCheck.some(Boolean);
    const livePlaying = battlePlaying && !selectedCard && state.phase === 'live' && !state.over && !inCheck;
    if (livePlaying) {
      advanceClock += dt;
      const interval = 1 / PLAY_TICKS_PER_SECOND;
      if (advanceClock >= interval) {
        advanceClock = Math.min(advanceClock - interval, interval);
        if (!advanceInFlight && !busy) void autoAdvance();
      }
    } else {
      advanceClock = 0;
    }
    const looping = battlePlaying && !selectedCard;
    if (looping) {
      const range = battleLoopRange();
      const upper = Math.min(frames.length - 1, range.end);
      let next = playPos + dt * PLAY_TICKS_PER_SECOND;
      if (upper <= range.start) next = range.start;
      else if (next < range.start || next >= upper + 1) next = range.start;
      playPos = next;
      const floor = clamp(Math.floor(playPos), range.start, upper);
      if (floor !== lastHudFloor) {
        scrubTick = floor;
        applyBattleTerrainTo(floor);
        lastHudFloor = floor;
        updateBattleHud();
        updateProspective();
      }
    }
    updatePlayhead();
    updateBattleScene();
    battleBoard.render();
  } else if (activeView === 'replay' && replay && replay.frames.length > 0) {
    if (playing) {
      const last = replay.frames.length - 1;
      replayPos += dt * PLAY_TICKS_PER_SECOND;
      if (replayPos >= last) {
        replayPos = last;
        const finalFrame = last;
        stopReplayPlayback();
        if (finalFrame !== replayFrame) setReplayFrame(finalFrame);
        else setReplayFrame(finalFrame);
      } else {
        const nextFrame = Math.floor(replayPos);
        if (nextFrame !== replayFrame) setReplayFrame(nextFrame);
      }
    }
    updateReplayPlayhead();
    updateReplayScene();
    replayBoard.render();
  }
  requestAnimationFrame(tickLoop);
}

requestAnimationFrame(tickLoop);

/* --------------------------------------------------------------- marks --- */

function colourOf(key) {
  if (!key) return 'red';
  const name = key.split(':').pop();
  return COLORS.includes(name) ? name : 'red';
}
