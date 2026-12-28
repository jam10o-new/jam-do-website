/**
 * A small WebGL stage shared by the battle board and the Tower.
 *
 * The scene is drawn as vertex-coloured triangles into an off-screen texture,
 * then sent to the screen through one shader that gives both views the same
 * look: a trace of scanlines and grain, chromatic fringing that pulses on
 * impacts, block glitches, a flash and a shake. When WebGL is missing the
 * owner falls back to drawing its triangles on the 2D overlay.
 */

const SCENE_VS = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aGlow;
uniform mat4 uViewProj;
uniform vec3 uEye;
varying vec3 vColor;
varying float vDist;
varying float vGlow;
void main() {
  vColor = aColor;
  vGlow = aGlow;
  vDist = distance(aPos, uEye);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const SCENE_FS = `
precision mediump float;
varying vec3 vColor;
varying float vDist;
varying float vGlow;
uniform vec3 uFogColor;
uniform vec3 uFog;
void main() {
  float d = clamp((vDist - uFog.x) / max(1.0, uFog.y - uFog.x), 0.0, 1.0) * uFog.z * (1.0 - vGlow);
  gl_FragColor = vec4(mix(vColor, uFogColor, d), 1.0);
}`;

const POST_VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const POST_FS = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uTime;
uniform float uGlitch;
uniform float uChroma;
uniform float uFlash;
uniform vec3 uFlashColor;
uniform float uScan;
uniform float uRewind;
uniform float uVignette;
uniform vec2 uShift;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec4 tap(vec2 uv) { return texture2D(uScene, clamp(uv, 0.001, 0.999)); }
void main() {
  vec2 uv = vUv;
  float tick = floor(uTime * 16.0);
  float row = floor(uv.y * 26.0);
  float on = step(1.0 - uGlitch * 0.55, hash(vec2(row, tick)));
  float disp = (hash(vec2(row + 31.0, tick + 3.0)) - 0.5) * 0.14 * on * uGlitch;
  float sliceOn = step(0.992 - uGlitch * 0.07, hash(vec2(tick * 0.5, 17.0)));
  float sliceY = hash(vec2(tick, 5.0));
  float inSlice = (1.0 - step(0.035, abs(uv.y - sliceY))) * sliceOn;
  uv.x += disp + inSlice * uGlitch * (hash(vec2(tick, 9.0)) - 0.5) * 0.16;
  uv -= uShift / uRes;

  vec2 o = vec2(0.6 / uRes.x, 0.6 / uRes.y);
  vec4 c = tap(uv);
  vec4 s = tap(uv + vec2(o.x, 0.0)) + tap(uv - vec2(o.x, 0.0)) + tap(uv + vec2(0.0, o.y)) + tap(uv - vec2(0.0, o.y));
  vec3 col = (c.rgb * 2.0 + s.rgb) / 6.0;
  float a = clamp((c.a * 2.0 + s.a) / 6.0, 0.0, 1.0);
  float ca = (uChroma * 2.6 + 0.3) / uRes.x;
  col.r = tap(uv + vec2(ca, 0.0)).r;
  col.b = tap(uv - vec2(ca, 0.0)).b;

  float scan = 0.5 + 0.5 * sin(vUv.y * uRes.y * 3.14159);
  col *= 1.0 - uScan * scan * 0.5;
  float g = hash(vUv * uRes + fract(uTime) * 91.0);
  col += (g - 0.5) * (0.045 + uRewind * 0.22 + uGlitch * 0.1);
  float track = fract(vUv.y + uTime * 0.45);
  col = mix(col, vec3(0.9, 0.95, 1.0), uRewind * (1.0 - smoothstep(0.0, 0.05, abs(track - 0.5))) * 0.3);
  vec2 d = vUv - 0.5;
  float vig = smoothstep(0.95, 0.3, length(d) * 1.25);
  col *= mix(1.0, vig, uVignette);
  col = mix(col, uFlashColor, uFlash);
  gl_FragColor = vec4(col * a, a);
}`;

/** Vertex layout: position (3), colour (3), glow (1). Glow keeps a vertex clear of fog. */
export const STRIDE = 7;

/** Grows as triangles are added; colours are 0..1 triples. */
export class MeshBuilder {
  constructor(capacity = 16384) {
    this.data = new Float32Array(capacity * STRIDE);
    this.length = 0;
  }

  grow(need) {
    if (this.length + need <= this.data.length) return;
    const next = new Float32Array(Math.max(this.data.length * 2, this.length + need));
    next.set(this.data.subarray(0, this.length));
    this.data = next;
  }

  vertex(p, color, glow = 0) {
    this.grow(STRIDE);
    const d = this.data;
    let i = this.length;
    d[i++] = p[0];
    d[i++] = p[1];
    d[i++] = p[2];
    d[i++] = color[0];
    d[i++] = color[1];
    d[i++] = color[2];
    d[i] = glow;
    this.length += STRIDE;
  }

  tri(a, b, c, color, glow = 0) {
    this.vertex(a, color, glow);
    this.vertex(b, color, glow);
    this.vertex(c, color, glow);
  }

  quad(a, b, c, d, color, glow = 0) {
    this.vertex(a, color, glow);
    this.vertex(b, color, glow);
    this.vertex(c, color, glow);
    this.vertex(a, color, glow);
    this.vertex(c, color, glow);
    this.vertex(d, color, glow);
  }

  trim() {
    return this.data.slice(0, this.length);
  }
}

export class GLStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.width = 0;
    this.height = 0;
    this.fbo = null;
    this.texture = null;
    this.depthBuffer = null;
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.release();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.init();
      this.width = 0;
    });
    this.init();
  }

  get available() {
    return this.gl !== null && !this.lost;
  }

  release() {
    const gl = this.gl;
    if (!gl) return;
    // After a loss the driver frees everything itself; these calls are only
    // needed when a stage is retired while its context is still alive.
    try {
      gl.deleteBuffer(this.quad);
      gl.deleteBuffer(this.buffer);
      gl.deleteProgram(this.sceneProgram);
      gl.deleteProgram(this.postProgram);
      if (!this.lost) this.deleteTarget();
    } catch (error) {
      /* the context is already gone */
    }
    this.gl = null;
    this.fbo = null;
    this.texture = null;
    this.depthBuffer = null;
  }

  deleteTarget() {
    const gl = this.gl;
    if (!gl) return;
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.depthBuffer) gl.deleteRenderbuffer(this.depthBuffer);
    this.fbo = null;
    this.texture = null;
    this.depthBuffer = null;
  }

  compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  link(gl, vertexSource, fragmentSource) {
    const vertex = this.compile(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = this.compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }

  init() {
    try {
      const gl = this.canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true }) || this.canvas.getContext('experimental-webgl');
      if (!gl) return;
      const scene = this.link(gl, SCENE_VS, SCENE_FS);
      const post = this.link(gl, POST_VS, POST_FS);
      if (!scene || !post) return;
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      this.gl = gl;
      this.sceneProgram = scene;
      this.postProgram = post;
      this.aPos = gl.getAttribLocation(scene, 'aPos');
      this.aColor = gl.getAttribLocation(scene, 'aColor');
      this.aGlow = gl.getAttribLocation(scene, 'aGlow');
      this.uViewProj = gl.getUniformLocation(scene, 'uViewProj');
      this.uEye = gl.getUniformLocation(scene, 'uEye');
      this.uFogColor = gl.getUniformLocation(scene, 'uFogColor');
      this.uFog = gl.getUniformLocation(scene, 'uFog');
      this.aQuad = gl.getAttribLocation(post, 'aPos');
      this.u = {};
      for (const name of ['uScene', 'uRes', 'uTime', 'uGlitch', 'uChroma', 'uFlash', 'uFlashColor', 'uScan', 'uRewind', 'uVignette', 'uShift']) {
        this.u[name] = gl.getUniformLocation(post, name);
      }
      this.buffer = gl.createBuffer();
      this.quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    } catch (error) {
      this.gl = null;
    }
  }

  /** Size the stage in CSS pixels; the drawing buffer uses device pixels. */
  resize(width, height, dpr) {
    if (!this.gl || width <= 0 || height <= 0) return false;
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    if (pw === this.width && ph === this.height && this.fbo) return false;
    this.width = pw;
    this.height = ph;
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.deleteTarget();
    const gl = this.gl;
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.depthBuffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthBuffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, pw, ph);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthBuffer);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) {
      this.deleteTarget();
      this.release();
    }
    return true;
  }

  upload(data) {
    const gl = this.gl;
    if (!gl) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  /** Start a frame: clear to transparent so the backdrop shows around the geometry. */
  begin(viewProj, eye, fog) {
    const gl = this.gl;
    if (!gl || !this.fbo) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.sceneProgram);
    gl.uniformMatrix4fv(this.uViewProj, false, viewProj);
    gl.uniform3fv(this.uEye, eye);
    gl.uniform3fv(this.uFogColor, fog.color);
    gl.uniform3fv(this.uFog, fog.nearFarAmount);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(this.aPos);
    gl.enableVertexAttribArray(this.aColor);
    gl.enableVertexAttribArray(this.aGlow);
    gl.vertexAttribPointer(this.aPos, 3, gl.FLOAT, false, STRIDE * 4, 0);
    gl.vertexAttribPointer(this.aColor, 3, gl.FLOAT, false, STRIDE * 4, 12);
    gl.vertexAttribPointer(this.aGlow, 1, gl.FLOAT, false, STRIDE * 4, 24);
    return true;
  }

  /** Draw `count` vertices of the uploaded mesh, starting `start` vertices in. */
  draw(start, count) {
    const gl = this.gl;
    const from = count === undefined ? 0 : start;
    const amount = count === undefined ? start : count;
    if (amount > 0) gl.drawArrays(gl.TRIANGLES, from, amount);
  }

  /** Forget the depth of everything drawn so far but keep its picture, so the next draw is depth-tested against nothing. */
  clearDepth() {
    const gl = this.gl;
    if (!gl) return;
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  /** Point the scene at another projection without touching what is drawn. */
  setViewProj(matrix) {
    const gl = this.gl;
    if (!gl) return;
    gl.uniformMatrix4fv(this.uViewProj, false, matrix);
  }

  /** Finish a frame by sending the off-screen scene through the glitch shader. */
  end(o = {}) {
    const gl = this.gl;
    if (!gl || !this.fbo) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.postProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.u.uScene, 0);
    gl.uniform2f(this.u.uRes, this.width, this.height);
    gl.uniform1f(this.u.uTime, o.time ?? 0);
    gl.uniform1f(this.u.uGlitch, o.glitch ?? 0);
    gl.uniform1f(this.u.uChroma, o.chroma ?? 0);
    gl.uniform1f(this.u.uFlash, o.flash ?? 0);
    gl.uniform3fv(this.u.uFlashColor, o.flashColor ?? [1, 1, 1]);
    gl.uniform1f(this.u.uScan, o.scan ?? 0.16);
    gl.uniform1f(this.u.uRewind, o.rewind ?? 0);
    gl.uniform1f(this.u.uVignette, o.vignette ?? 0.55);
    gl.uniform2f(this.u.uShift, o.shiftX ?? 0, o.shiftY ?? 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(this.aQuad);
    gl.vertexAttribPointer(this.aQuad, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
  }
}
