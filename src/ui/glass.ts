import { Spring, clamp } from '../physics/spring';
import type { ShapeU } from '../gl/renderer';

export interface GlassStyle {
  frost: number; tint: number; shadow: number; sheen: number;
  bezel: number; refract: number; dispersion: number; spill: number; iris: number;
}

const STYLE_KEYS = ['frost', 'tint', 'shadow', 'sheen', 'bezel', 'refract', 'dispersion', 'spill', 'iris'] as const;

export class Label {
  el: HTMLElement;
  op = new Spring(0, 220, 30);
  blur = new Spring(14, 120, 24);
  sc = new Spring(0.94, 180, 20);
  reveal = 1;                      // horizontal mask reveal 0..1 (start button intro)
  private last = '';
  constructor(el: HTMLElement) { this.el = el; }

  show(k = 120, c = 22) { this.op.to(1, 260, 32); this.blur.to(0, k, c); this.sc.to(1, 170, 18); this.access(true); }
  hide(fast = true) { this.op.to(0, fast ? 420 : 200, 40); this.blur.to(12, fast ? 320 : 140, 30); this.sc.to(0.94, 260, 30); this.access(false); }

  access(on: boolean) {
    this.el.tabIndex = on ? 0 : -1;
    this.el.setAttribute('aria-hidden', on ? 'false' : 'true');
  }

  step(dt: number) { this.op.step(dt); this.blur.step(dt); this.sc.step(dt); }

  render(cx: number, cy: number, extraBlur: number, scale: number) {
    const o = clamp(this.op.v, 0, 1);
    const b = Math.max(0, this.blur.v + extraBlur);
    const s = this.sc.v * scale;
    let mask = '';
    if (this.reveal < 0.999) {
      const half = clamp(this.reveal, 0, 1) * 62;
      mask = `linear-gradient(90deg, transparent ${50 - half - 8}%, #000 ${50 - half + 6}%, #000 ${50 + half - 6}%, transparent ${50 + half + 8}%)`;
    }
    const sig = `${cx.toFixed(2)}|${cy.toFixed(2)}|${o.toFixed(3)}|${b.toFixed(2)}|${s.toFixed(4)}|${mask}`;
    if (sig === this.last) return;
    this.last = sig;
    const st = this.el.style;
    st.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0) translate(-50%, -50%) scale(${s.toFixed(4)})`;
    st.opacity = o.toFixed(3);
    st.filter = b > 0.05 ? `blur(${b.toFixed(2)}px)` : 'none';
    st.visibility = o < 0.004 ? 'hidden' : 'visible';
    st.webkitMaskImage = mask; st.maskImage = mask;
  }
}

export class Glass {
  id: string;
  x = new Spring(0, 140, 18); y = new Spring(0, 140, 18);
  w = new Spring(0, 140, 18); h = new Spring(0, 140, 18); r = new Spring(0, 140, 18);
  sc = new Spring(1, 300, 18);
  glow = new Spring(0, 260, 26);
  hold = new Spring(0, 60, 14);
  hover = new Spring(0, 220, 20);
  pres = new Spring(0, 220, 28);
  dx = new Spring(0, 900, 60); dy = new Spring(0, 900, 60);
  st: Record<(typeof STYLE_KEYS)[number], Spring>;
  parent?: Glass;
  labels: Label[] = [];
  jelly = 1;
  lx = 0; ly = 0;
  pointerInside = false;
  enabled = false;
  pressBlur = 2.6;
  hoverZoom = 0.03;

  constructor(id: string, style: GlassStyle) {
    this.id = id;
    this.st = {} as Glass['st'];
    for (const k of STYLE_KEYS) this.st[k] = new Spring(style[k], 90, 19);
  }

  style(s: Partial<GlassStyle>, k = 90, c = 19) {
    for (const key of STYLE_KEYS) if (s[key] !== undefined) this.st[key].to(s[key]!, k, c);
  }
  snapStyle(s: GlassStyle) { for (const key of STYLE_KEYS) this.st[key].snap(s[key]); }

  rect(x: number, y: number, w: number, h: number, r: number, k?: number, c?: number) {
    this.x.to(x, k, c); this.y.to(y, k, c); this.w.to(w, k, c); this.h.to(h, k, c); this.r.to(r, k, c);
  }
  snapRect(x: number, y: number, w: number, h: number, r: number) {
    this.x.snap(x); this.y.snap(y); this.w.snap(w); this.h.snap(h); this.r.snap(r);
  }
  copyRect(o: Glass) {
    this.x.snap(o.x.v); this.y.snap(o.y.v); this.w.snap(o.w.v); this.h.snap(o.h.v); this.r.snap(o.r.v);
  }

  private springs(): Spring[] {
    return [this.x, this.y, this.w, this.h, this.r, this.sc, this.glow, this.hold, this.hover, this.pres, this.dx, this.dy,
      ...Object.values(this.st)];
  }

  step(dt: number) {
    for (const s of this.springs()) s.step(dt);
    for (const l of this.labels) l.step(dt);
  }

  center(): [number, number] {
    let cx = this.x.v + this.dx.v, cy = this.y.v + this.dy.v;
    const p = this.parent;
    if (p) {
      const pcx = p.x.v, pcy = p.y.v;
      cx = pcx + p.dx.v + (cx - pcx) * p.sc.v;
      cy = pcy + p.dy.v + (cy - pcy) * p.sc.v;
    }
    return [cx, cy];
  }

  size(): [number, number] {
    const ps = (this.parent ? this.parent.sc.v : 1) * (1 + this.hoverZoom * this.hover.v);
    return [Math.max(0, this.w.v * this.sc.v * ps) / 2, Math.max(0, this.h.v * this.sc.v * ps) / 2];
  }

  /** inverse deformation (jelly stretch along motion + press squash), column-major */
  inverse(): [number, number, number, number] {
    const ex = (this.dx.v * 0.0016 + this.dx.vel * 0.00036 + this.x.vel * 0.00026) * this.jelly;
    const ey = (this.dy.v * 0.0016 + this.dy.vel * 0.00036 + this.y.vel * 0.00026) * this.jelly;
    const len = Math.hypot(ex, ey);
    const a = Math.min(len, 0.32);
    let F00 = 1, F01 = 0, F10 = 0, F11 = 1;
    if (a > 1e-4) {
      const ux = ex / len, uy = ey / len;
      const b = a * 0.42;
      // F = I + a*u u^T - b*p p^T  (p ⟂ u)
      F00 = 1 + a * ux * ux - b * uy * uy;
      F11 = 1 + a * uy * uy - b * ux * ux;
      F01 = F10 = a * ux * uy + b * ux * uy;
    }
    const hq = clamp(this.hold.v, 0, 1.2);
    const sx = 1 + 0.045 * hq, sy = 1 - 0.06 * hq;
    F00 *= sx; F01 *= sx; F10 *= sy; F11 *= sy;
    const det = F00 * F11 - F01 * F10 || 1;
    // inverse of row-major [[F00,F01],[F10,F11]] → column-major for GLSL mat2(c0.x, c0.y, c1.x, c1.y)
    const i00 = F11 / det, i01 = -F01 / det, i10 = -F10 / det, i11 = F00 / det;
    return [i00, i10, i01, i11];
  }

  sdf(px: number, py: number): number {
    const [cx, cy] = this.center();
    const [hw, hh] = this.size();
    const m = this.inverse();
    const qx0 = px - cx, qy0 = py - cy;
    const qx = m[0] * qx0 + m[2] * qy0, qy = m[1] * qx0 + m[3] * qy0;
    const r = Math.min(this.r.v, hw, hh);
    const ax = Math.abs(qx) - hw + r, ay = Math.abs(qy) - hh + r;
    return Math.hypot(Math.max(ax, 0), Math.max(ay, 0)) + Math.min(Math.max(ax, ay), 0) - r;
  }

  uniform(): ShapeU {
    const [cx, cy] = this.center();
    const [hw, hh] = this.size();
    const s = this.st;
    return {
      cx, cy, hw, hh,
      radius: Math.max(0, Math.min(this.r.v * this.sc.v, hw, hh)),
      presence: clamp(this.pres.v, 0, 1),
      glow: clamp(this.glow.v, 0, 1.2),
      iris: s.iris.v,
      inv: this.inverse(),
      lx: this.pointerInside ? this.lx : cx, ly: this.pointerInside ? this.ly : cy,
      hold: clamp(this.hold.v, 0, 1.3), hover: clamp(this.hover.v, 0, 1),
      frost: clamp(s.frost.v, 0, 1), tint: s.tint.v, shadow: s.shadow.v, sheen: s.sheen.v,
      bezel: s.bezel.v, refract: s.refract.v, dispersion: s.dispersion.v, spill: s.spill.v,
    };
  }

  renderLabels() {
    const [cx, cy] = this.center();
    const speed = Math.hypot(this.x.vel + this.dx.vel, this.y.vel + this.dy.vel);
    const motion = Math.min(speed * 0.0022, 5);
    const press = clamp(this.glow.v, 0, 1) * this.pressBlur;
    const scale = this.sc.v * (this.parent ? this.parent.sc.v : 1) * (1 + this.hoverZoom * this.hover.v);
    const presence = clamp(this.pres.v, 0, 1);
    for (const l of this.labels) {
      const keep = l.op.v;
      l.op.v = keep * presence;
      l.render(cx, cy, motion + press, 1 + (scale - 1) * 0.85);
      l.op.v = keep;
    }
  }
}
