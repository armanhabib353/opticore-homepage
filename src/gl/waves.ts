// Two silk light lines. Endpoints are pinned to the viewport edges;
// everything between breathes like a slow water swell.

type P = [number, number];

interface LineDef {
  pts: P[];              // normalized control points (x / W, y / H), first & last sit on an edge
  sheenSide: 1 | -1;     // which side of the line receives the soft fold light
  phase: number;
  amp: number;           // fraction of min(W, H)
}

export const LINES: LineDef[] = [
  { // left edge → dips under the logo → exits through the top edge on the right
    pts: [[0, 0.265], [0.16, 0.36], [0.31, 0.515], [0.47, 0.56], [0.62, 0.45], [0.76, 0.26], [0.895, 0.0]],
    sheenSide: -1, phase: 0.0, amp: 0.026,
  },
  { // upper-left edge → sweeps low through the centre → exits the right edge
    pts: [[0, 0.115], [0.13, 0.215], [0.27, 0.39], [0.44, 0.585], [0.62, 0.6], [0.8, 0.5], [1.0, 0.355]],
    sheenSide: 1, phase: 2.1, amp: 0.03,
  },
];

const SAMPLES = 140;

function catmull(p0: P, p1: P, p2: P, p3: P, t: number): P {
  const t2 = t * t, t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

function sampleCurve(pts: P[], W: number, H: number): P[] {
  const px = pts.map(([x, y]) => [x * W, y * H] as P);
  // mirror end tangents so the curve leaves the edge naturally
  const first: P = [2 * px[0][0] - px[1][0], 2 * px[0][1] - px[1][1]];
  const n = px.length;
  const last: P = [2 * px[n - 1][0] - px[n - 2][0], 2 * px[n - 1][1] - px[n - 2][1]];
  const all = [first, ...px, last];
  const out: P[] = [];
  const segs = n - 1;
  for (let i = 0; i <= SAMPLES; i++) {
    const u = (i / SAMPLES) * segs;
    const s = Math.min(Math.floor(u), segs - 1);
    out.push(catmull(all[s], all[s + 1], all[s + 2], all[s + 3], u - s));
  }
  return out;
}

export interface WaveInput {
  W: number; H: number; time: number;
  progress: number;          // intro draw-in 0..1
  mouse: P; mouseAmt: number;
  calm: boolean;             // prefers-reduced-motion
}

export interface WaveMesh { core: Float32Array; halo: Float32Array; sheen: Float32Array; shade: Float32Array; count: number }

// Cache the base curves per viewport size.
let cacheKey = '';
let baseCurves: P[][] = [];

export function buildWaves(inp: WaveInput): WaveMesh[] {
  const { W, H, time } = inp;
  const key = `${W}x${H}`;
  if (key !== cacheKey) { baseCurves = LINES.map((l) => sampleCurve(l.pts, W, H)); cacheKey = key; }
  const m = Math.min(W, H);
  const meshes: WaveMesh[] = [];

  LINES.forEach((def, li) => {
    const base = baseCurves[li];
    const pts: P[] = [];
    const nrm: P[] = [];
    const speed = inp.calm ? 0.35 : 1;
    // displaced points
    for (let i = 0; i <= SAMPLES; i++) {
      const t = i / SAMPLES;
      const a = base[Math.max(i - 1, 0)], b = base[Math.min(i + 1, SAMPLES)];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const nx = -ty, ny = tx;
      const env = Math.pow(Math.sin(Math.PI * t), 1.15);
      const T = time * speed;
      const w =
        Math.sin(Math.PI * 2 * (1.15 * t) - 0.52 * T + def.phase) * 0.55 +
        Math.sin(Math.PI * 2 * (0.62 * t) + 0.31 * T + def.phase * 1.7) * 0.35 +
        Math.sin(Math.PI * 2 * (2.3 * t) - 0.83 * T + def.phase * 0.6) * 0.12;
      const dx = nx * w * def.amp * m * env;
      const dy = ny * w * def.amp * m * env;
      pts.push([base[i][0] + dx, base[i][1] + dy]);
    }
    for (let i = 0; i <= SAMPLES; i++) {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, SAMPLES)];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      nrm.push([-ty, tx]);
    }

    const visible = Math.max(0, Math.min(SAMPLES, Math.floor(inp.progress * SAMPLES)));
    const count = visible + 1;
    const core = new Float32Array(count * 2 * 4);
    const halo = new Float32Array(count * 2 * 4);
    const sheen = new Float32Array(count * 2 * 4);
    const shade = new Float32Array(count * 2 * 4);
    const coreW = 1.25, haloW = 11, sheenW = 0.15 * m, shadeW = 0.07 * m;
    for (let i = 0; i < count; i++) {
      const t = i / SAMPLES;
      const [x, y] = pts[i];
      const [nx, ny] = nrm[i];
      // head fade during draw-in + slow light travelling along the line
      const head = inp.progress >= 1 ? 1 : Math.min(1, (visible - i) / 18);
      const travel = 0.72 + 0.28 * Math.sin(Math.PI * 2 * (t * 1.4) - time * 0.45 + def.phase);
      const endFade = Math.min(1, Math.sin(Math.PI * t) * 3.0 + 0.35);
      const a = head * travel * endFade;
      const o = i * 8;
      core.set([x + nx * coreW, y + ny * coreW, 1, a, x - nx * coreW, y - ny * coreW, -1, a], o);
      halo.set([x + nx * haloW, y + ny * haloW, 1, a, x - nx * haloW, y - ny * haloW, -1, a], o);
      const s = def.sheenSide;
      sheen.set([x, y, 0, a, x + nx * sheenW * s, y + ny * sheenW * s, 1, a], o);
      shade.set([x, y, 0, a, x - nx * shadeW * s, y - ny * shadeW * s, 1, a], o);
    }
    meshes.push({ core, halo, sheen, shade, count: count * 2 });
  });
  return meshes;
}
