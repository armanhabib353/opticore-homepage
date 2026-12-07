import { FULL_VS, BG_FS, LINE_VS, LINE_FS, LOGO_VS, LOGO_FS, DOWN_FS, UP_FS, GLASS_FS, MAX_SHAPES } from './shaders';
import { buildWaves, WaveInput } from './waves';

export interface ShapeU {
  cx: number; cy: number; hw: number; hh: number;
  radius: number; presence: number; glow: number; iris: number;
  inv: [number, number, number, number];   // inverse deformation, column major
  lx: number; ly: number; hold: number; hover: number;
  frost: number; tint: number; shadow: number; sheen: number;
  bezel: number; refract: number; dispersion: number; spill: number;
}

export interface LayerU { shapes: ShapeU[]; k: number; shadowOff: [number, number]; shadowBlur: number; tintColor: [number, number, number] }

export interface FrameU {
  time: number;
  intro: number;
  waves: Omit<WaveInput, 'W' | 'H' | 'time'>;
  logo: { cx: number; cy: number; w: number; h: number; opacity: number; bias: number };
  lightDir: [number, number];
  panel: LayerU;
  controls: LayerU;
}

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
interface Target { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

export class Renderer {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  scale = 1;
  W = 0; H = 0;              // css px
  private quad!: WebGLVertexArrayObject;
  private lineVao!: WebGLVertexArrayObject;
  private lineBuf!: WebGLBuffer;
  private progs: Record<string, Prog> = {};
  private scene?: Target; private panelOut?: Target;
  private heavy: Target[] = []; private light: Target[] = [];
  private logoTex: WebGLTexture | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.progs.bg = this.prog(FULL_VS, BG_FS, ['uRes', 'uTime', 'uIntro']);
    this.progs.line = this.prog(LINE_VS, LINE_FS, ['uRes', 'uColor', 'uAlpha', 'uMode']);
    this.progs.logo = this.prog(LOGO_VS, LOGO_FS, ['uRes', 'uRect', 'uTex', 'uOpacity', 'uBias']);
    this.progs.down = this.prog(FULL_VS, DOWN_FS, ['uTex', 'uHalf']);
    this.progs.up = this.prog(FULL_VS, UP_FS, ['uTex', 'uHalf']);
    const gu = ['uScene', 'uBlur', 'uRes', 'uScale', 'uTime', 'uCount', 'uK', 'uLightDir', 'uShadowOff', 'uShadowBlur', 'uDither', 'uTintColor',
      'uA', 'uB', 'uM', 'uL', 'uC', 'uD'];
    this.progs.glass = this.prog(FULL_VS, GLASS_FS, gu);

    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.lineVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.lineVao);
    this.lineBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  private prog(vs: string, fs: string, names: string[]): Prog {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.bindAttribLocation(p, 0, 'aData');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    const u: Prog['u'] = {};
    for (const n of names) u[n] = gl.getUniformLocation(p, n) ?? gl.getUniformLocation(p, n + '[0]');
    return { p, u };
  }

  setLogo(img: HTMLImageElement) {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.logoTex = t;
  }

  private target(w: number, h: number, old?: Target): Target {
    const gl = this.gl;
    if (old) { gl.deleteFramebuffer(old.fb); gl.deleteTexture(old.tex); }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  resize(W: number, H: number, dpr: number) {
    this.scale = Math.min(dpr, 1.75);
    this.W = W; this.H = H;
    const pw = Math.max(1, Math.round(W * this.scale)), ph = Math.max(1, Math.round(H * this.scale));
    this.canvas.width = pw; this.canvas.height = ph;
    this.scene = this.target(pw, ph, this.scene);
    this.panelOut = this.target(pw, ph, this.panelOut);
    // heavy chain: 1/2 1/4 1/8 1/16 1/32 → up to 1/4
    const mk = (levels: number, arr: Target[]) => {
      arr.forEach((t) => { this.gl.deleteFramebuffer(t.fb); this.gl.deleteTexture(t.tex); });
      arr.length = 0;
      for (let i = 1; i <= levels; i++) arr.push(this.target(Math.max(1, pw >> i), Math.max(1, ph >> i)));
    };
    mk(5, this.heavy);
    mk(3, this.light);
  }

  private bindTarget(t: Target | null) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
    gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height);
  }

  private drawQuad() { const gl = this.gl; gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

  /** dual-kawase blur; returns the level that was blurred back up to `upTo` (index into chain) */
  private blur(src: Target, chain: Target[], upTo: number, spread: number): Target {
    const gl = this.gl;
    const { down, up } = this.progs;
    gl.useProgram(down.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(down.u.uTex, 0);
    let prev = src;
    for (const t of chain) {
      this.bindTarget(t);
      gl.bindTexture(gl.TEXTURE_2D, prev.tex);
      gl.uniform2f(down.u.uHalf, (0.5 / prev.w) * spread, (0.5 / prev.h) * spread);
      this.drawQuad();
      prev = t;
    }
    gl.useProgram(up.p);
    gl.uniform1i(up.u.uTex, 0);
    for (let i = chain.length - 2; i >= upTo; i--) {
      const t = chain[i];
      this.bindTarget(t);
      gl.bindTexture(gl.TEXTURE_2D, prev.tex);
      gl.uniform2f(up.u.uHalf, (0.5 / prev.w) * spread, (0.5 / prev.h) * spread);
      this.drawQuad();
      prev = t;
    }
    return prev;
  }

  private drawScene(f: FrameU) {
    const gl = this.gl;
    const { W, H } = this;
    this.bindTarget(this.scene!);
    const bg = this.progs.bg;
    gl.disable(gl.BLEND);
    gl.useProgram(bg.p);
    gl.uniform2f(bg.u.uRes, W, H);
    gl.uniform1f(bg.u.uTime, f.time);
    gl.uniform1f(bg.u.uIntro, f.intro);
    this.drawQuad();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // silk lines
    const meshes = buildWaves({ W, H, time: f.time, ...f.waves });
    const ln = this.progs.line;
    gl.useProgram(ln.p);
    gl.uniform2f(ln.u.uRes, W, H);
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    const pass = (data: Float32Array, count: number, color: [number, number, number], alpha: number, mode: number) => {
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
      gl.uniform3f(ln.u.uColor, ...color);
      gl.uniform1f(ln.u.uAlpha, alpha);
      gl.uniform1i(ln.u.uMode, mode);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, count);
    };
    for (const m of meshes) {
      if (m.count < 4) continue;
      pass(m.shade, m.count, [0.42, 0.44, 0.72], 0.075 * f.intro, 1);
      pass(m.sheen, m.count, [1, 1, 1], 0.42 * f.intro, 1);
    }
    for (const m of meshes) {
      if (m.count < 4) continue;
      pass(m.halo, m.count, [1, 1, 1], 0.55, 0);
      pass(m.core, m.count, [1, 1, 1], 1.0, 0);
    }

    // logo
    if (this.logoTex && f.logo.opacity > 0.001) {
      const lg = this.progs.logo;
      gl.useProgram(lg.p);
      gl.uniform2f(lg.u.uRes, W, H);
      gl.uniform4f(lg.u.uRect, f.logo.cx, f.logo.cy, f.logo.w, f.logo.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.logoTex);
      gl.uniform1i(lg.u.uTex, 0);
      gl.uniform1f(lg.u.uOpacity, f.logo.opacity);
      gl.uniform1f(lg.u.uBias, f.logo.bias);
      this.drawQuad();
    }
    gl.disable(gl.BLEND);
  }

  private glass(src: Target, blur: Target, layer: LayerU, out: Target | null, f: FrameU) {
    const gl = this.gl;
    const g = this.progs.glass;
    this.bindTarget(out);
    gl.useProgram(g.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(g.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, blur.tex); gl.uniform1i(g.u.uBlur, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(g.u.uRes, this.W, this.H);
    gl.uniform1f(g.u.uScale, this.scale);
    gl.uniform1f(g.u.uTime, f.time);
    gl.uniform1f(g.u.uK, Math.max(layer.k, 0.5));
    gl.uniform2f(g.u.uLightDir, f.lightDir[0], f.lightDir[1]);
    gl.uniform2f(g.u.uShadowOff, layer.shadowOff[0], layer.shadowOff[1]);
    gl.uniform1f(g.u.uShadowBlur, layer.shadowBlur);
    gl.uniform1f(g.u.uDither, out ? 0.0 : 1.0);
    gl.uniform3f(g.u.uTintColor, ...layer.tintColor);
    const n = Math.min(layer.shapes.length, MAX_SHAPES);
    const A = new Float32Array(MAX_SHAPES * 4), B = A.slice(), M = A.slice(), L = A.slice(), C = A.slice(), D = A.slice();
    for (let i = 0; i < n; i++) {
      const s = layer.shapes[i], o = i * 4;
      A.set([s.cx, s.cy, s.hw, s.hh], o);
      B.set([s.radius, s.presence, s.glow, s.iris], o);
      M.set(s.inv, o);
      L.set([s.lx, s.ly, s.hold, s.hover], o);
      C.set([s.frost, s.tint, s.shadow, s.sheen], o);
      D.set([s.bezel, s.refract, s.dispersion, s.spill], o);
    }
    gl.uniform1i(g.u.uCount, n);
    gl.uniform4fv(g.u.uA, A); gl.uniform4fv(g.u.uB, B); gl.uniform4fv(g.u.uM, M);
    gl.uniform4fv(g.u.uL, L); gl.uniform4fv(g.u.uC, C); gl.uniform4fv(g.u.uD, D);
    this.drawQuad();
  }

  render(f: FrameU) {
    if (!this.scene) return;
    this.drawScene(f);
    let base = this.scene;
    if (f.panel.shapes.length) {
      const heavy = this.blur(this.scene, this.heavy, 1, 2.1);
      this.glass(this.scene, heavy, f.panel, this.panelOut!, f);
      base = this.panelOut!;
    }
    const light = this.blur(base, this.light, 0, 1.0);
    this.glass(base, light, f.controls, null, f);
  }
}
