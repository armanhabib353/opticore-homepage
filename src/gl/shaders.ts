// GLSL sources for the Opticore Liquid Glass renderer.

export const FULL_VS = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main(){
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// ---------------------------------------------------------------- background
export const BG_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec2 uRes;      // css px
uniform float uTime;
uniform float uIntro;   // 0 → 1

float blob(vec2 q, vec2 c, vec2 r){ vec2 d = (q - c) / r; return exp(-dot(d, d)); }

void main(){
  vec2 q = vec2(vUv.x, 1.0 - vUv.y);            // 0..1, y down
  float asp = uRes.x / uRes.y;
  float t = uTime;

  // Cloud Grey → soft lavender diagonal base
  float g = clamp(q.x * 0.55 + q.y * 0.62, 0.0, 1.0);
  vec3 c0 = vec3(0.972, 0.975, 0.992);
  vec3 c1 = vec3(0.882, 0.894, 0.958);
  vec3 col = mix(c0, c1, smoothstep(0.05, 1.05, g));

  // luminous white bloom (left / top) like the reference silk light
  col = mix(col, vec3(1.0), 0.55 * blob(q, vec2(0.04 + 0.02 * sin(t * 0.11), 0.30), vec2(0.42, 0.55)));
  col = mix(col, vec3(1.0), 0.35 * blob(q, vec2(0.50, -0.05), vec2(0.55, 0.25)));

  // very soft brand-tinted ambient fields (Sky Cyan / Vivid Violet / Electric Blue)
  col = mix(col, vec3(0.62, 0.86, 0.98), 0.10 * blob(q, vec2(0.12 + 0.03 * sin(t * 0.07), 0.92), vec2(0.38, 0.35)));
  col = mix(col, vec3(0.78, 0.66, 0.98), 0.12 * blob(q, vec2(0.92, 0.18 + 0.04 * cos(t * 0.06)), vec2(0.30, 0.42)));
  col = mix(col, vec3(0.66, 0.72, 0.98), 0.10 * blob(q, vec2(0.86, 0.95), vec2(0.40, 0.30)));

  // gentle vignette
  vec2 v = (q - 0.5) * vec2(asp, 1.0) / asp;
  col *= 1.0 - 0.06 * dot(v, v) * 2.0;

  col = mix(vec3(1.0), col, uIntro);
  o = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- wave lines
export const LINE_VS = /* glsl */ `#version 300 es
in vec4 aData;          // x, y (css px), v (-1..1 across / 0..1 sheen), a (alpha)
uniform vec2 uRes;
out float vV;
out float vA;
void main(){
  vV = aData.z; vA = aData.w;
  vec2 c = aData.xy / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

export const LINE_FS = /* glsl */ `#version 300 es
precision highp float;
in float vV;
in float vA;
out vec4 o;
uniform vec3 uColor;
uniform float uAlpha;
uniform int uMode;      // 0 gaussian line, 1 one-sided sheen
void main(){
  float a;
  if (uMode == 0) a = exp(-vV * vV * 3.2);
  else { float s = clamp(vV, 0.0, 1.0); a = (1.0 - s) * (1.0 - s) * smoothstep(0.0, 0.08, s + 0.02); }
  a *= uAlpha * vA;
  o = vec4(uColor * a, a);
}`;

// ---------------------------------------------------------------- logo quad
export const LOGO_VS = /* glsl */ `#version 300 es
in vec2 aPos;
uniform vec2 uRes;
uniform vec4 uRect;     // cx, cy, w, h (css)
out vec2 vUv;
void main(){
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  vec2 p = uRect.xy + aPos * vec2(0.5, -0.5) * uRect.zw;
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

export const LOGO_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform float uOpacity;
uniform float uBias;
void main(){
  o = texture(uTex, vUv, uBias) * uOpacity;   // premultiplied
}`;

// ---------------------------------------------------------------- dual kawase
export const DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uHalf;
void main(){
  vec4 s = texture(uTex, vUv) * 4.0;
  s += texture(uTex, vUv - uHalf);
  s += texture(uTex, vUv + uHalf);
  s += texture(uTex, vUv + vec2(uHalf.x, -uHalf.y));
  s += texture(uTex, vUv - vec2(uHalf.x, -uHalf.y));
  o = s / 8.0;
}`;

export const UP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uHalf;
void main(){
  vec4 s = texture(uTex, vUv + vec2(-uHalf.x * 2.0, 0.0));
  s += texture(uTex, vUv + vec2(-uHalf.x, uHalf.y)) * 2.0;
  s += texture(uTex, vUv + vec2(0.0, uHalf.y * 2.0));
  s += texture(uTex, vUv + vec2(uHalf.x, uHalf.y)) * 2.0;
  s += texture(uTex, vUv + vec2(uHalf.x * 2.0, 0.0));
  s += texture(uTex, vUv + vec2(uHalf.x, -uHalf.y)) * 2.0;
  s += texture(uTex, vUv + vec2(0.0, -uHalf.y * 2.0));
  s += texture(uTex, vUv + vec2(-uHalf.x, -uHalf.y)) * 2.0;
  o = s / 12.0;
}`;

// ---------------------------------------------------------------- liquid glass
export const MAX_SHAPES = 16;

export const GLASS_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;

#define N ${MAX_SHAPES}
uniform sampler2D uScene;
uniform sampler2D uBlur;
uniform vec2  uRes;       // css px
uniform float uScale;     // device px per css px
uniform float uTime;
uniform int   uCount;
uniform float uK;         // liquid merge radius (px)
uniform vec2  uLightDir;  // towards light, css space (y down)
uniform vec2  uShadowOff;
uniform float uShadowBlur;
uniform float uDither;
uniform vec3  uTintColor;

uniform vec4 uA[N];  // cx, cy, half w, half h
uniform vec4 uB[N];  // radius, presence, press glow, iridescence
uniform vec4 uM[N];  // inverse deformation (column major mat2)
uniform vec4 uL[N];  // light x, light y, hold, hover
uniform vec4 uC[N];  // frost, tint, shadow, sheen
uniform vec4 uD[N];  // bezel, refraction, dispersion, spill

float sdRR(vec2 p, vec2 b, float r){
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float shapeD(int i, vec2 p){
  vec2 q = p - uA[i].xy;
  q = mat2(uM[i].x, uM[i].y, uM[i].z, uM[i].w) * q;
  float r = min(uB[i].x, min(uA[i].z, uA[i].w));
  return sdRR(q, uA[i].zw, r);
}

float dist(vec2 p){
  float d = 1e5;
  for (int i = 0; i < N; i++){
    if (i >= uCount) break;
    float di = shapeD(i, p);
    if (i == 0) { d = di; continue; }
    float h = clamp(0.5 + 0.5 * (di - d) / uK, 0.0, 1.0);
    d = mix(di, d, h) - uK * h * (1.0 - h);
  }
  return d;
}

struct Field { float d; vec4 b; vec4 l; vec4 c; vec4 e; };

Field field(vec2 p){
  Field f;
  f.d = 1e5; f.b = vec4(0); f.l = vec4(0); f.c = vec4(0); f.e = vec4(0);
  for (int i = 0; i < N; i++){
    if (i >= uCount) break;
    float di = shapeD(i, p);
    if (i == 0) { f.d = di; f.b = uB[0]; f.l = uL[0]; f.c = uC[0]; f.e = uD[0]; continue; }
    float h = clamp(0.5 + 0.5 * (di - f.d) / uK, 0.0, 1.0);
    f.d = mix(di, f.d, h) - uK * h * (1.0 - h);
    f.b = mix(uB[i], f.b, h);
    f.l = mix(uL[i], f.l, h);
    f.c = mix(uC[i], f.c, h);
    f.e = mix(uD[i], f.e, h);
  }
  return f;
}

// Opticore gradient flow: Sky Cyan → Optic Blue → Electric Blue → Core Purple → Vivid Violet
vec3 brand(float t){
  t = fract(t) * 5.0;
  vec3 c0 = vec3(0.208, 0.816, 0.961);
  vec3 c1 = vec3(0.075, 0.663, 0.914);
  vec3 c2 = vec3(0.141, 0.322, 0.851);
  vec3 c3 = vec3(0.475, 0.145, 0.910);
  vec3 c4 = vec3(0.647, 0.169, 0.980);
  if (t < 1.0) return mix(c0, c1, t);
  if (t < 2.0) return mix(c1, c2, t - 1.0);
  if (t < 3.0) return mix(c2, c3, t - 2.0);
  if (t < 4.0) return mix(c3, c4, t - 3.0);
  return mix(c4, c0, t - 4.0);
}

float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y * uScale - gl_FragCoord.y) / uScale;
  vec2 uv = vUv;
  vec3 scene = texture(uScene, uv).rgb;
  float dith = (hash(gl_FragCoord.xy + fract(uTime) * 17.0) - 0.5) / 255.0 * uDither;
  if (uCount == 0) { o = vec4(scene + dith, 1.0); return; }

  float d0 = dist(px);
  if (d0 > uShadowBlur + length(uShadowOff) + 24.0) { o = vec4(scene + dith, 1.0); return; }
  Field f = field(px);
  float d = f.d;
  float pres = f.b.y;
  float hold = f.l.z;
  vec3 col = scene;

  // ---- outside: drop shadow, light spill, brand halo
  float ds = dist(px - uShadowOff);
  float sh = (1.0 - smoothstep(-uShadowBlur * 0.35, uShadowBlur, ds)) * f.c.z * pres;
  col = mix(col, col * vec3(0.80, 0.805, 0.83), sh);
  float outside = max(d, 0.0);
  // light from a held button pools on the surface beneath it
  col += vec3(1.0, 0.99, 1.0) * hold * f.e.w * 0.42 * exp(-max(ds, 0.0) / 7.0) * smoothstep(-2.0, 3.0, d) * pres;
  col += vec3(1.0) * f.b.z * 0.06 * (1.0 - 0.6 * hold) * exp(-outside / 8.0) * pres;

  vec2 e = vec2(0.6, 0.0);
  vec2 g2 = vec2(dist(px + e.xy) - dist(px - e.xy), dist(px + e.yx) - dist(px - e.yx));
  vec2 n = g2 / max(length(g2), 1e-5);              // outward normal
  vec2 L = normalize(uLightDir);
  float facing = max(dot(n, L), 0.0);
  float back = max(dot(n, -L), 0.0);
  float ang = atan(n.y, n.x) / 6.2831853;
  vec3 ir = brand(ang + px.x / uRes.x * 0.35 + uTime * 0.035);

  float halo = exp(-outside / 9.0) * smoothstep(-1.0, 1.0, d) * f.b.w * pres;
  col = mix(col, ir, halo * 0.22);

  float cov = clamp(0.5 - d * uScale, 0.0, 1.0);
  if (cov > 0.0){
    float depth = max(-d, 0.0);
    float bez = max(min(f.e.x, f.b.x * 1.05), 2.0);
    float x = clamp(depth / bez, 0.0, 1.0);
    float edge = 1.0 - x;
    // convex edge: rays at the rim bend inward
    float lens = 1.0 - sqrt(max(1.0 - edge * edge, 0.0));
    lens = mix(lens, edge * edge, 0.35);
    vec2 off = -n * lens * f.e.y;
    float disp = f.e.z * lens;
    vec2 k = vec2(1.0 / uRes.x, -1.0 / uRes.y);
    vec2 oR = off * (1.0 - disp), oG = off, oB = off * (1.0 + disp);
    vec3 sharp = vec3(texture(uScene, uv + oR * k).r, texture(uScene, uv + oG * k).g, texture(uScene, uv + oB * k).b);
    vec3 soft  = vec3(texture(uBlur,  uv + oR * k * 1.15).r, texture(uBlur, uv + oG * k * 1.15).g, texture(uBlur, uv + oB * k * 1.15).b);
    float frost = clamp(f.c.x + f.b.z * 0.45 + hold * 0.25, 0.0, 1.0);
    vec3 g = mix(sharp, soft, frost);
    // neutral frosted body: desaturate a touch, lift toward white
    float lum = dot(g, vec3(0.299, 0.587, 0.114));
    g = mix(g, vec3(lum), 0.35);
    g = mix(g, uTintColor, f.c.y);
    // soft inner glow: centre of the slab is brighter than its edges
    float inner = 1.0 - exp(-depth / (bez * 2.4));
    g += inner * f.c.w;
    // the edge zone looks a little darker where the thick glass refracts
    float band = smoothstep(0.0, 0.25, x) * (1.0 - smoothstep(0.35, 1.0, x));
    g *= 1.0 - band * 0.055 * (1.0 - f.b.z) * smoothstep(18.0, 24.0, bez);   // panel only: buttons stay even
    g -= pow(edge, 4.0) * 0.035 * back;
    // press: lit from within
    g = mix(g, vec3(0.975, 0.978, 0.985), f.b.z * 0.78 * (1.0 - 0.72 * clamp(hold, 0.0, 1.0)));
    // crisp thin light rim, strongest towards the light and on the opposite lower edge
    float rim = exp(-depth / 0.9);
    float rim2 = exp(-depth / 2.6);
    g += rim * (0.015 + 0.30 * pow(facing, 1.6) + 0.24 * pow(back, 1.8));
    g += rim2 * 0.035 * (facing + 0.6 * back);
    // optional brand accent (off by default)
    g = mix(g, ir, clamp(f.b.w * rim2 * 0.5, 0.0, 0.6));
    // press-and-hold light
    float hd = length(px - f.l.xy);
    float sig = max(f.b.x * 0.85, 20.0);
    g += hold * (0.34 * exp(-hd * hd / (2.0 * sig * sig)) + 0.10 * exp(-hd / (sig * 3.0)));
    g += hold * (0.5 * rim + 0.22 * rim2) * (0.35 + 0.65 * exp(-hd / (sig * 2.6)));
    g = mix(g, g * vec3(0.94), hold * 0.3 * smoothstep(sig * 0.8, sig * 3.0, hd));
    g += f.l.w * (0.025 + 0.04 * rim2);
    col = mix(col, g, cov * pres);
  }
  o = vec4(col + dith, 1.0);
}`;
