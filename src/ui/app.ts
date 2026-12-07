import { Renderer, FrameU, LayerU } from '../gl/renderer';
import { Spring, clamp, ease } from '../physics/spring';
import { Glass, GlassStyle, Label } from './glass';

// ------------------------------------------------------------------ styles
const S_START: GlassStyle = { frost: 0.88, tint: 0.06, shadow: 0.42, sheen: 0, bezel: 16, refract: 13, dispersion: 0.12, spill: 0.55, iris: 0 };
const S_PILL: GlassStyle = { frost: 0.85, tint: 0.08, shadow: 0.3, sheen: 0, bezel: 13, refract: 10, dispersion: 0.1, spill: 0.5, iris: 0 };
const S_OPT: GlassStyle = { frost: 0.85, tint: 0.08, shadow: 0.26, sheen: 0, bezel: 12, refract: 9, dispersion: 0.1, spill: 0.45, iris: 0 };
const S_PANEL: GlassStyle = { frost: 1.0, tint: 0.14, shadow: 0.5, sheen: 0.045, bezel: 24, refract: 18, dispersion: 0.1, spill: 0.3, iris: 0 };

type Mode = 'intro' | 'idle' | 'form';

interface Layout {
  W: number; H: number;
  logo: { cx: number; cy: number; w: number; h: number };
  start: { x: number; y: number; w: number; h: number };
  panel: { x: number; y: number; w: number; h: number; r: number };
  pill: { w: number; h: number; ow: number; oh: number };
  closed: { sel: number; skip: number };
  open: { sel: number; opts: number[]; skip: number };
}

interface Active {
  g: Glass | null; id: number; sx: number; sy: number; moved: boolean; t0: number; holdTimer?: number;
}

export class App {
  r: Renderer;
  ui: HTMLElement;
  logoAspect: number;
  L!: Layout;
  mode: Mode = 'intro';
  dropdown = false;
  t0 = performance.now();
  time = 0;
  lastT = performance.now();
  introStart = 0;
  startShown = false;
  loaded = false;

  panel: Glass; main: Glass; skip: Glass; opts: Glass[];
  lblStart: Label; lblSelect: Label; lblSkip: Label; optLabels: Label[];
  selectText: HTMLElement; skipText: HTMLElement;
  kCtl = new Spring(12, 60, 14);
  kPanel = new Spring(1, 60, 14);
  hl: Glass[];            // hidden helper droplets (control layer)
  ph: Glass[];            // hidden helper droplets (panel layer)
  chevron = new Spring(0, 160, 18);
  mouse = { x: -1e4, y: -1e4, inside: false };
  mouseAmt = new Spring(0, 30, 11);
  light = { x: -0.5, y: -0.86 };
  active: Active | null = null;
  queue: { ch: string; at: number; fn: () => void }[] = [];
  clock = 0;              // animation clock (s), drives all choreography
  timeScale = 1;
  selected = -1;
  calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  platforms = ['Company', 'Individual', "Other's"];

  constructor(r: Renderer, ui: HTMLElement, logoAspect: number) {
    this.r = r; this.ui = ui; this.logoAspect = logoAspect;
    const $ = (id: string) => document.getElementById(id)!;

    this.panel = new Glass('panel', S_PANEL);
    this.panel.jelly = 0.32;
    this.panel.pressBlur = 0;
    this.main = new Glass('main', S_START);
    this.skip = new Glass('skip', S_PILL);
    this.opts = [0, 1, 2].map((i) => new Glass('opt' + i, S_OPT));
    this.opts.forEach((o) => (o.hoverZoom = 0.075));
    this.skip.hoverZoom = 0.04;
    this.main.hoverZoom = 0.04;
    this.hl = Array.from({ length: 10 }, (_, i) => this.makeHelper('h' + i, S_PILL));
    this.ph = [0, 1].map((i) => this.makeHelper('ph' + i, S_PANEL));
    for (const g of [this.main, this.skip, ...this.opts, ...this.hl]) g.parent = this.panel;

    this.lblStart = new Label($('lbl-start'));
    this.lblSelect = new Label($('lbl-select'));
    this.lblSkip = new Label($('lbl-skip'));
    this.optLabels = [0, 1, 2].map((i) => new Label($('lbl-o' + i)));
    this.selectText = $('lbl-select').querySelector('.txt') as HTMLElement;
    this.skipText = $('lbl-skip').querySelector('.txt') as HTMLElement;
    this.main.labels = [this.lblStart, this.lblSelect];
    this.skip.labels = [this.lblSkip];
    this.opts.forEach((g, i) => (g.labels = [this.optLabels[i]]));
    for (const l of [this.lblStart, this.lblSelect, this.lblSkip, ...this.optLabels]) l.access(false);

    this.layout();
    this.bind();
  }

  // ---------------------------------------------------------------- layout
  layout() {
    const W = innerWidth, H = innerHeight;
    this.r.resize(W, H, devicePixelRatio || 1);
    let lh = Math.min(H * 0.38, (W * 0.66) / this.logoAspect);
    const logo = { cx: W / 2, cy: H * 0.442, w: lh * this.logoAspect, h: lh };
    const sw = clamp(W * 0.15, 200, 280);
    const sh = clamp(sw * 0.3, 60, 80);
    let sy = Math.max(H * 0.815, logo.cy + logo.h / 2 + sh * 1.25);
    sy = Math.min(sy, H - sh * 0.5 - 28);
    const pw = W < 720 ? W - 28 : Math.min(W * 0.62, 1000);
    const ph = Math.min(clamp(H * 0.48, 360, 520), H - 40);
    const pcy = H * 0.47;
    const pillW = Math.min(clamp(W * 0.17, 236, 300), pw - 56);
    const pillH = 50, optH = 46;
    const gap = 12;
    let s = 62;
    s = Math.min(s, (ph - pillH - 64) / 4);
    s = Math.max(s, 54);
    this.L = {
      W, H, logo,
      start: { x: W / 2, y: sy, w: sw, h: sh },
      panel: { x: W / 2, y: pcy, w: pw, h: ph, r: Math.min(ph * 0.2, 84) },
      pill: { w: pillW, h: pillH, ow: pillW * 0.94, oh: optH },
      closed: { sel: pcy - (pillH + gap) / 2, skip: pcy + (pillH + gap) / 2 },
      open: { sel: pcy - 2 * s, opts: [pcy - s, pcy, pcy + s], skip: pcy + 2 * s },
    };
    this.reflow(true);
  }

  /** put everything at the resting targets of the current state */
  private reflow(snap: boolean) {
    const L = this.L;
    const set = (g: Glass, x: number, y: number, w: number, h: number, r: number) =>
      snap ? g.snapRect(x, y, w, h, r) : g.rect(x, y, w, h, r);
    if (this.mode === 'form') {
      set(this.panel, L.panel.x, L.panel.y, L.panel.w, L.panel.h, L.panel.r);
      const sy = this.dropdown ? L.open.sel : L.closed.sel;
      set(this.main, L.panel.x, sy, L.pill.w, L.pill.h, L.pill.h / 2);
      set(this.skip, L.panel.x, this.dropdown ? L.open.skip : L.closed.skip, L.pill.w, L.pill.h, L.pill.h / 2);
      this.opts.forEach((g, i) => {
        if (this.dropdown) set(g, L.panel.x, L.open.opts[i], L.pill.ow, L.pill.oh, L.pill.oh / 2);
        else set(g, L.panel.x, sy, L.pill.ow * 0.6, L.pill.oh * 0.7, L.pill.oh * 0.35);
      });
    } else {
      const st = L.start;
      set(this.main, st.x, st.y, st.w, st.h, st.h / 2);
      set(this.panel, st.x, st.y, st.w, st.h, st.h / 2);
      set(this.skip, st.x, st.y, st.w * 0.8, st.h * 0.8, st.h * 0.4);
      this.opts.forEach((g) => set(g, st.x, st.y, st.w * 0.6, st.h * 0.6, st.h * 0.3));
    }
  }

  // ---------------------------------------------------------------- timers
  private later(ch: string, ms: number, fn: () => void) {
    this.queue.push({ ch, at: this.clock + (this.calm ? ms * 0.5 : ms) / 1000, fn });
  }
  private cancel(ch: string) { this.queue = this.queue.filter((q) => q.ch !== ch); }
  private runQueue() {
    if (!this.queue.length) return;
    const due = this.queue.filter((q) => q.at <= this.clock);
    if (!due.length) return;
    this.queue = this.queue.filter((q) => q.at > this.clock);
    due.sort((x, y) => x.at - y.at).forEach((q) => q.fn());
  }

  // ---------------------------------------------------------------- sequences
  markLoaded() { this.loaded = true; }

  /** start-button reveal — a blurred bead of glass stretches into the pill and the label focuses from its centre */
  private makeHelper(id: string, st: GlassStyle) {
    const g = new Glass(id, st);
    g.dy = new Spring(0, 150, 6.5);      // loose: lets droplets bob up and down
    g.dx = new Spring(0, 150, 8);
    g.jelly = 0.7;
    g.pressBlur = 0;
    return g;
  }

  /**
   * Water-drop splash: a droplet appears (optionally travelling from `from`), splits into three
   * separate drops that fly to both sides bobbing up/down, then they flow back together and
   * the body fills out into the final shape with a wobbly overshoot.
   */
  private splash(ch: string, g: Glass, x: number, y: number, w: number, h: number, r: number, hs: Glass[],
    o: { style: GlassStyle; delay?: number; from?: [number, number]; big?: boolean; keep?: boolean }) {
    const t0 = o.delay ?? 0;
    const big = !!o.big;
    const [sx, sy] = o.from ?? [x, y];
    const drop = big ? Math.min(h * 0.4, w * 0.2) : h * 0.95;
    const bob = big ? 0.55 : 2.6;              // vertical kick strength (× h)
    this.later(ch, t0, () => {
      if (o.keep) {
        g.w.to(drop, 260, 22); g.h.to(drop, 260, 22); g.r.to(drop * 0.46, 260, 22);
      } else {
        g.snapRect(sx, sy, drop, drop, drop * 0.44);
        g.sc.snap(0.72).to(1, 240, 14);
        g.pres.snap(0).to(1, 320, 32);
      }
      g.x.to(x, 150, 15); g.y.to(y, 135, 13.5);
      hs.forEach((hh) => {
        const d = drop * 0.8;
        hh.snapStyle(o.style); hh.dx.snap(0); hh.dy.snap(0);
        hh.snapRect(sx, sy, d, d, d / 2);
        hh.pres.snap(0).to(1, 320, 32);
        hh.x.to(x, 150, 15); hh.y.to(y, 135, 13.5);
      });
    });
    // split: drops fly to both sides, separating into 2-3 droplets
    this.later(ch, t0 + (o.keep ? 140 : 60), () => hs.forEach((hh, j) => {
      const side = j === 0 ? -1 : j === 1 ? 1 : 0;
      const d = drop * (j < 2 ? 0.85 : 0.7);
      const gap = drop * 0.2;                       // small gap → a thin liquid neck bridges it
      const off = j < 2 ? drop / 2 + (d * 1.08) / 2 + gap : 0;
      hh.x.to(x + side * off, 135 + j * 10, 11.5);
      hh.w.to(d * 1.08, 160, 12); hh.h.to(d, 160, 11); hh.r.to(d / 2, 160, 12);
      hh.dy.kick((side || 1) * h * bob * (j < 2 ? 1 : -0.9));
    }));
    // merge: the body stretches out, droplets swell into waves on its rim
    this.later(ch, t0 + (o.keep ? 380 : 300), () => {
      g.w.to(w, 80, 8.8); g.h.to(h, 125, 10); g.r.to(r, 125, 11.5);
      hs.forEach((hh, j) => {
        const side = j === 0 ? -1 : j === 1 ? 1 : 0;
        const reach = j < 2 ? 0.37 : 0;
        const d = big ? h * (j < 2 ? 0.62 : 0.5) : h * (j < 2 ? 1.08 : 1.0);
        hh.x.to(x + side * w * reach, 115, 10.5);
        hh.w.to(d * 1.2, 120, 10); hh.h.to(d, 120, 9.5); hh.r.to(d / 2, 120, 10);
        hh.dy.kick(-(side || 1) * h * bob * 1.15);
      });
    });
    // droplets dissolve into the finished shape
    this.later(ch, t0 + (o.keep ? 660 : 580), () => hs.forEach((hh, j) => {
      const side = j === 0 ? -1 : j === 1 ? 1 : 0;
      const d = Math.min(h, w) * 0.45;
      hh.x.to(x + side * w * 0.22, 110, 16);
      hh.w.to(d, 110, 16); hh.h.to(d, 110, 16); hh.r.to(d / 2, 110, 16);
    }));
    this.later(ch, t0 + (o.keep ? 800 : 720), () => hs.forEach((hh) => hh.pres.to(0, 180, 28)));
  }

  private revealStart() {
    this.startShown = true;
    this.cancel('seq');
    const st = this.L.start;
    const m = this.main;
    m.snapStyle(S_START);
    m.glow.snap(0.2).to(0, 60, 14);
    this.kCtl.snap(st.h * 0.95 * 0.62);
    this.later('seq', 520, () => this.kCtl.to(10, 8, 5.6));
    this.splash('seq', m, st.x, st.y, st.w, st.h, st.h / 2, [this.hl[0], this.hl[1], this.hl[2]], { style: S_START });
    const lb = this.lblStart;
    lb.blur.snap(14); lb.op.snap(0); lb.sc.snap(0.9); lb.reveal = 0;
    this.later('seq', 520, () => { lb.show(80, 15); lb.op.to(1, 110, 20); });
    this.mode = 'idle';
    m.enabled = true;
  }

  openForm() {
    if (this.mode === 'form') return;
    this.cancel('seq'); this.cancel('dd');
    this.mode = 'form';
    this.dropdown = false;
    const L = this.L;
    const { panel: p, main: m, skip: s } = this;
    const from: [number, number] = [m.x.v + m.dx.v, m.y.v + m.dy.v];

    // the panel splashes out of the button: droplet → three drops → one wide slab of glass
    p.snapStyle({ ...S_PANEL, frost: 0.7, bezel: 16, refract: 13 });
    p.style(S_PANEL, 60, 15);
    p.dx.snap(0); p.dy.snap(0); p.sc.snap(1);
    p.glow.snap(0.5).to(0, 50, 13);
    this.kPanel.snap(Math.min(L.panel.h * 0.4, L.panel.w * 0.2) * 0.62);
    this.later('seq', 560, () => this.kPanel.to(1, 6, 4.9));
    this.splash('seq', p, L.panel.x, L.panel.y, L.panel.w, L.panel.h, L.panel.r, this.ph, { style: S_PANEL, from, big: true });
    p.enabled = true;

    // the Start button gathers into a drop and re-splashes as the select pill
    this.lblStart.hide();
    m.style(S_PILL, 80, 17);
    this.kCtl.snap(L.pill.h * 0.95 * 0.62);
    this.later('seq', 620, () => this.kCtl.to(10, 8, 5.6));
    this.splash('seq', m, L.panel.x, L.closed.sel, L.pill.w, L.pill.h, L.pill.h / 2, [this.hl[0], this.hl[1]],
      { style: S_PILL, keep: true, delay: 60 });
    this.later('seq', 620, () => this.lblSelect.show(90, 17));

    // "skip" falls out of it as its own drop and splashes open
    s.snapStyle(S_PILL);
    s.pres.snap(0);
    this.later('seq', 150, () => {
      this.splash('seq', s, L.panel.x, L.closed.skip, L.pill.w, L.pill.h, L.pill.h / 2, [this.hl[2], this.hl[3]],
        { style: S_PILL, from: [m.x.v, m.y.v] });
    });
    this.later('seq', 720, () => this.lblSkip.show(90, 17));
    s.enabled = true;

    this.opts.forEach((o) => { o.copyRect(m); o.pres.snap(0); o.enabled = false; });
    this.chevron.to(0);
  }

  closeForm() {
    if (this.mode !== 'form') return;
    this.cancel('seq'); this.cancel('dd');
    const L = this.L;
    const st = L.start;
    const { panel: p, main: m, skip: s } = this;
    this.mode = 'idle';

    if (this.dropdown) {
      this.dropdown = false;
      this.chevron.to(0);
      this.opts.forEach((o, i) => {
        o.rect(L.panel.x, L.closed.sel, L.pill.ow * 0.6, L.pill.oh * 0.7, L.pill.oh * 0.35, 150, 17);
        this.optLabels[i].hide();
        o.enabled = false;
        this.later('seq', 240, () => o.pres.to(0, 300, 34));
      });
    }
    this.lblSelect.hide(); this.lblSkip.hide();
    s.enabled = false; p.enabled = false;
    for (const hh of [...this.hl, ...this.ph]) hh.pres.to(0, 300, 34);
    this.kPanel.to(1, 40, 12);

    // skip drips back into the main pill
    s.rect(L.panel.x, L.closed.sel, L.pill.w * 0.72, L.pill.h * 0.8, L.pill.h * 0.4, 150, 17);
    this.later('seq', 260, () => s.pres.to(0, 280, 34));

    // pill travels home and turns back into Start Now
    this.later('seq', 110, () => {
      m.style(S_START, 70, 16);
      m.x.to(st.x, 115, 15);
      m.y.to(st.y, 100, 13.5);
      m.w.to(st.w, 105, 12); m.h.to(st.h, 130, 14); m.r.to(st.h / 2, 130, 14);
    });
    this.later('seq', 520, () => { this.lblStart.reveal = 1; this.lblStart.show(80, 16); });

    // panel condenses into the pill
    p.style({ frost: 0.6, bezel: 16, refract: 13 }, 80, 18);
    p.x.to(st.x, 105, 16);
    p.y.to(st.y, 92, 15.5);
    p.w.to(st.w, 92, 14.5);
    p.h.to(st.h, 105, 15.5);
    p.r.to(st.h / 2, 105, 16);
    this.later('seq', 470, () => p.pres.to(0, 120, 22));

    this.kCtl.snap(30).to(12, 10, 6.5);
  }

  toggleDropdown() { if (this.dropdown) this.closeDropdown(-1); else this.openDropdown(); }

  openDropdown() {
    if (this.mode !== 'form' || this.dropdown) return;
    this.cancel('dd');
    this.dropdown = true;
    const L = this.L;
    const m = this.main;
    this.chevron.to(1);
    // header rises while the three options pour out downwards — all one liquid
    m.y.to(L.open.sel, 150, 15);
    this.skip.y.to(L.open.skip, 135, 14.5);
    this.opts.forEach((o, i) => {
      o.snapStyle(S_OPT);
      o.glow.snap(0.5).to(0, 70, 14);
      o.dx.snap(0); o.dy.snap(0); o.hover.snap(0);
      const l = this.optLabels[i];
      l.op.snap(0); l.blur.snap(16); l.sc.snap(0.9);
      // each option drips out of the header as a drop, then splashes sideways into a pill
      this.splash('dd', o, L.panel.x, L.open.opts[i], L.pill.ow, L.pill.oh, L.pill.oh / 2,
        [this.hl[4 + i * 2], this.hl[5 + i * 2]], { style: S_OPT, from: [m.x.v, m.y.v], delay: i * 45 });
      this.later('dd', 520 + i * 60, () => l.show(95, 17));
      o.enabled = true;
    });
    const rowGap = L.open.opts[1] - L.open.opts[0] - L.pill.oh * 0.95;
    this.kCtl.snap(Math.max(L.pill.oh * 0.95 * 0.62, rowGap * 2.0));
    this.later('dd', 430, () => this.kCtl.to(6, 13, 7.2));
  }

  closeDropdown(choice: number) {
    if (!this.dropdown) return;
    this.cancel('dd');
    this.dropdown = false;
    const L = this.L;
    const m = this.main;
    this.chevron.to(0);
    for (const hh of this.hl.slice(4)) hh.pres.to(0, 300, 34);
    this.opts.forEach((o, i) => {
      o.enabled = false;
      this.optLabels[i].hide();
      this.later('dd', (2 - i) * 26, () => {
        o.rect(L.panel.x, L.closed.sel, L.pill.ow * 0.6, L.pill.oh * 0.7, L.pill.oh * 0.35, 150 + i * 8, 16.5);
      });
      this.later('dd', 330, () => o.pres.to(0, 320, 36));
    });
    m.y.to(L.closed.sel, 125, 14);
    this.skip.y.to(L.closed.skip, 125, 14);
    this.kCtl.snap(30).to(10, 11, 6.6);
    if (choice >= 0) {
      this.selected = choice;
      const lb = this.lblSelect;
      lb.blur.to(10, 300, 30); lb.op.to(0.2, 300, 34);
      this.later('dd', 170, () => {
        this.selectText.textContent = this.platforms[choice];
        this.lblSelect.el.setAttribute('aria-label', `Platform: ${this.platforms[choice]}. Change platform`);
        lb.show(90, 16);
        m.glow.snap(0.5).to(0, 60, 13);
      });
      const sk = this.lblSkip;
      if (this.skipText.textContent !== 'Continue') {
        sk.blur.to(10, 300, 30); sk.op.to(0.2, 300, 34);
        this.later('dd', 230, () => { this.skipText.textContent = 'Continue'; sk.show(90, 16); });
      }
    }
  }

  private continueAction() {
    const s = this.skip;
    s.glow.snap(0.9).to(0, 40, 11);
    s.sc.kick(1.2);
    window.dispatchEvent(new CustomEvent('opticore:continue', {
      detail: { platform: this.selected >= 0 ? this.platforms[this.selected] : null },
    }));
  }

  private activate(g: Glass) {
    if (g === this.main) {
      if (this.mode === 'idle') this.openForm();
      else if (this.mode === 'form') this.toggleDropdown();
    } else if (g === this.skip) this.continueAction();
    else {
      const i = this.opts.indexOf(g);
      if (i >= 0) this.closeDropdown(i);
    }
  }

  // ---------------------------------------------------------------- input
  private hit(x: number, y: number): Glass | null {
    const order = [...this.opts, this.skip, this.main];
    for (const g of order) if (g.enabled && g.pres.v > 0.5 && g.sdf(x, y) < 2) return g;
    if (this.mode === 'form' && this.panel.enabled && this.panel.pres.v > 0.5 && this.panel.sdf(x, y) < 0) return this.panel;
    return null;
  }

  private press(g: Glass, x: number, y: number) {
    g.pointerInside = true; g.lx = x; g.ly = y;
    if (g === this.panel) { g.sc.to(1.012, 260, 20); g.glow.to(0.16, 200, 26); }
    else { g.sc.to(g === this.main && this.mode === 'idle' ? 1.13 : 1.1, 320, 17); g.glow.to(1, 280, 26); }
  }

  private release(g: Glass) {
    g.sc.to(1, 240, 11);
    g.glow.to(0, 110, 18);
    g.hold.to(0, 90, 15);
    g.dx.to(0, 210, 9.5);
    g.dy.to(0, 210, 9.5);
  }

  private rubber(d: number, dim: number) {
    const s = Math.sign(d), a = Math.abs(d);
    return s * (dim * 0.55) * (1 - 1 / (a / (dim * 0.9) + 1));
  }

  private bind() {
    const ui = this.ui;
    addEventListener('resize', () => this.layout());
    addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (this.active) return;
      const g = this.mode === 'intro' ? null : this.hit(e.clientX, e.clientY);
      this.active = { g, id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, t0: performance.now() };
      if (g) {
        e.preventDefault();
        this.press(g, e.clientX, e.clientY);
        this.active.holdTimer = window.setTimeout(() => {
          if (this.active && this.active.g === g && !this.active.moved) g.hold.to(1, 34, 9.5);
        }, 260);
      }
    }, { passive: false });

    addEventListener('pointermove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.inside = true;
      const a = this.active;
      if (a && a.id === e.pointerId && a.g) {
        const g = a.g;
        const ddx = e.clientX - a.sx, ddy = e.clientY - a.sy;
        if (!a.moved && Math.hypot(ddx, ddy) > 9) {
          a.moved = true;
          g.hold.to(0, 80, 14);
        }
        const big = g === this.panel;
        const dimX = big ? 120 : Math.max(g.w.v, 140);
        const dimY = big ? 90 : Math.max(g.h.v * 2.4, 110);
        g.dx.to(this.rubber(ddx, dimX), big ? 500 : 620, big ? 48 : 46);
        g.dy.to(this.rubber(ddy, dimY), big ? 500 : 620, big ? 48 : 46);
        g.lx = e.clientX; g.ly = e.clientY;
      }
      this.updateHover();
    });

    const up = (e: PointerEvent) => {
      const a = this.active;
      if (!a || a.id !== e.pointerId) return;
      this.active = null;
      clearTimeout(a.holdTimer);
      if (a.g) {
        const g = a.g;
        this.release(g);
        g.pointerInside = false;
        const inside = g.sdf(e.clientX, e.clientY) < 24;
        if (!a.moved && inside && e.type === 'pointerup') this.activate(g);
      } else if (!a.moved && this.mode === 'form' && e.type === 'pointerup') {
        const dist = Math.hypot(e.clientX - a.sx, e.clientY - a.sy);
        if (dist < 9) this.closeForm();
      }
      this.updateHover();
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('pointerleave', () => { this.mouse.inside = false; });
    document.addEventListener('mouseleave', () => { this.mouse.inside = false; this.updateHover(); });

    // keyboard & assistive tech: the DOM labels are real buttons
    const map: [string, () => Glass][] = [
      ['lbl-start', () => this.main], ['lbl-select', () => this.main], ['lbl-skip', () => this.skip],
      ['lbl-o0', () => this.opts[0]], ['lbl-o1', () => this.opts[1]], ['lbl-o2', () => this.opts[2]],
    ];
    for (const [id, get] of map) {
      const el = document.getElementById(id)!;
      el.addEventListener('click', (e) => {
        if ((e as MouseEvent).detail !== 0) return;   // pointer clicks are handled by the glass hit-test
        const g = get();
        g.glow.snap(0.8).to(0, 60, 13); g.sc.kick(1.4);
        this.activate(g);
      });
      el.addEventListener('focus', () => get().hover.to(1));
      el.addEventListener('blur', () => get().hover.to(0));
    }
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (this.dropdown) this.closeDropdown(-1);
      else if (this.mode === 'form') this.closeForm();
    });
    ui.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private updateHover() {
    const h = this.mouse.inside && !this.active ? this.hit(this.mouse.x, this.mouse.y) : this.active?.g ?? null;
    for (const g of [this.main, this.skip, ...this.opts, this.panel]) {
      const on = g === h && g !== this.panel;
      if (document.activeElement && g.labels.some((l) => l.el === document.activeElement)) continue;
      g.hover.to(on ? 1 : 0);
      if (on && !this.active) { g.pointerInside = true; g.lx = this.mouse.x; g.ly = this.mouse.y; }
      else if (!this.active || this.active.g !== g) g.pointerInside = false;
    }
    document.body.style.cursor = h && h !== this.panel ? 'pointer' : this.active?.g === this.panel ? 'grabbing' : 'default';
  }

  // ---------------------------------------------------------------- frame
  frameStep() { this.tick(false); }
  frame = () => this.tick(true);
  private tick(loop: boolean) {
    const now = performance.now();
    const dt = Math.min((now - this.lastT) / 1000, 1 / 30) * this.timeScale;
    this.lastT = now;
    this.clock += dt;
    this.time = this.clock;
    const it = this.time - this.introStart;
    this.runQueue();
    const L = this.L;

    if (this.mode === 'intro' && !this.startShown && it > 1.95 && this.loaded) this.revealStart();

    // step physics
    for (const g of [this.panel, ...this.ph, this.main, this.skip, ...this.opts, ...this.hl]) g.step(dt);
    this.kCtl.step(dt); this.kPanel.step(dt); this.chevron.step(dt);
    this.mouseAmt.to(this.mouse.inside ? 1 : 0).step(dt);

    // start label horizontal reveal follows the stretching bead
    if (this.lblStart.reveal < 1 && this.mode !== 'form') {
      this.lblStart.reveal = clamp((this.main.w.v / L.start.w - 0.45) / 0.5, 0, 1);
      if (this.main.w.v >= L.start.w * 0.985) this.lblStart.reveal = 1;
    }

    // light gently follows the pointer
    const mx = this.mouse.inside ? this.mouse.x / L.W - 0.5 : 0;
    const my = this.mouse.inside ? this.mouse.y / L.H - 0.5 : 0;
    this.light.x += (-0.5 + mx * 0.9 - this.light.x) * Math.min(1, dt * 3);
    this.light.y += (-0.86 + my * 0.7 - this.light.y) * Math.min(1, dt * 3);

    // intro curves
    const bgIntro = ease.outCubic(it / 0.9);
    const lineP = ease.inOutCubic((it - 0.25) / 1.55);
    const lo = ease.outCubic((it - 0.55) / 1.1);
    const logoScale = 0.955 + 0.045 * ease.outExpo((it - 0.55) / 1.4);
    const bias = 5.5 * (1 - ease.outCubic((it - 0.55) / 1.2));

    const panelLayer: LayerU = { shapes: [], k: this.kPanel.v, shadowOff: [0, 18], shadowBlur: 60, tintColor: [0.95, 0.955, 0.965] };
    for (const g of [this.panel, ...this.ph]) if (g.pres.v > 0.004) panelLayer.shapes.push(g.uniform());
    const ctl: LayerU = { shapes: [], k: this.kCtl.v, shadowOff: [0, 10], shadowBlur: 26, tintColor: [0.96, 0.963, 0.97] };
    for (const g of [this.main, this.skip, ...this.opts, ...this.hl]) if (g.pres.v > 0.004) ctl.shapes.push(g.uniform());

    const f: FrameU = {
      time: this.time,
      intro: bgIntro,
      waves: { progress: lineP, mouse: [0, 0], mouseAmt: 0, calm: this.calm },
      logo: { cx: L.logo.cx, cy: L.logo.cy, w: L.logo.w * logoScale, h: L.logo.h * logoScale, opacity: lo, bias },
      lightDir: [this.light.x, this.light.y],
      panel: panelLayer,
      controls: ctl,
    };
    this.r.render(f);

    for (const g of [this.main, this.skip, ...this.opts]) g.renderLabels();
    (this.lblSelect.el.querySelector('.chev') as HTMLElement).style.transform = `rotate(${(this.chevron.v * 180).toFixed(1)}deg)`;
    if (loop) requestAnimationFrame(this.frame);
  }

  run() {
    this.introStart = 0;
    this.t0 = performance.now();
    this.lastT = this.t0;
    requestAnimationFrame(this.frame);
  }
}
