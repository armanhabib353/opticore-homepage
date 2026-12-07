// Damped harmonic spring, integrated with fixed sub-steps for stable,
// frame-rate independent liquid motion.
export class Spring {
  v: number;
  vel = 0;
  target: number;
  k: number;
  c: number;

  constructor(v = 0, k = 170, c = 26) {
    this.v = v; this.target = v; this.k = k; this.c = c;
  }

  to(target: number, k?: number, c?: number) {
    this.target = target;
    if (k !== undefined) this.k = k;
    if (c !== undefined) this.c = c;
    return this;
  }

  snap(v: number) { this.v = v; this.target = v; this.vel = 0; return this; }

  kick(vel: number) { this.vel += vel; return this; }

  step(dt: number) {
    const h = 1 / 240;
    let t = dt;
    while (t > 1e-6) {
      const s = Math.min(h, t);
      const a = -this.k * (this.v - this.target) - this.c * this.vel;
      this.vel += a * s;
      this.v += this.vel * s;
      t -= s;
    }
  }

  get settled() { return Math.abs(this.v - this.target) < 0.01 && Math.abs(this.vel) < 0.01; }
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const ease = {
  outExpo: (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  outCubic: (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3),
  inOutCubic: (t: number) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
};
