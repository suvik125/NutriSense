// src/utils/webglWaterEngine.js
// Self-contained, zero-dependency WebGL1/WebGL2 GLSL Photorealistic Liquid Water Engine
// + 2D transient water-mist spray & swirling aerated micro-bubble particle overlay
// + automatic IntersectionObserver / document.hidden pause & graceful 2D fallback.

export const WATER_VISUAL_MIN_FRAC = 0.06;
export const WATER_VISUAL_MAX_FRAC = 0.78;
export const MAX_ACTIVE_SPLASHES = 3;
export const HYDRATION_WATER_ANIM_STORAGE_KEY = 'nutrisense_hydration_water_anim_v1';

export function loadHydrationWaterAnimPref(storage) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return true;
    const raw = store.getItem(HYDRATION_WATER_ANIM_STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveHydrationWaterAnimPref(enabled, storage) {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(HYDRATION_WATER_ANIM_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function mapFillPctToVisualHeightFrac(fillPct) {
  const pct = clamp(Number(fillPct) || 0, 0, 100);
  return WATER_VISUAL_MIN_FRAC + (pct / 100) * (WATER_VISUAL_MAX_FRAC - WATER_VISUAL_MIN_FRAC);
}

/**
 * Deterministic JS mirror of the GLSL 5-octave asymmetric Gerstner wave + decaying splash packets.
 * Returns normalized vertical displacement (fraction of canvas height, positive = upward).
 */
export function evaluateGerstnerWaveOffset(xNorm, timeSec, splashes = [], hover = null) {
  const x = clamp(Number(xNorm) || 0, 0, 1);
  const t = Number(timeSec) || 0;

  // 5 asymmetric wave octaves (sharper crests via raised sine, broader troughs)
  const w1 = Math.pow(0.5 + 0.5 * Math.sin(x * 7.2 - t * 1.45), 1.65) - 0.38;
  const w2 = Math.pow(0.5 + 0.5 * Math.sin(x * 13.4 + t * 1.92 + 1.1), 1.6) - 0.38;
  const w3 = Math.pow(0.5 + 0.5 * Math.sin(x * 21.8 - t * 2.55 + 2.4), 1.55) - 0.39;
  const w4 = Math.sin(x * 34.5 + t * 3.15 + 0.7) * 0.5;
  const w5 = Math.cos(x * 52.0 - t * 3.85 + 1.9) * 0.5;

  let offset =
    w1 * 0.017 +
    w2 * 0.011 +
    w3 * 0.0065 +
    w4 * 0.0032 +
    w5 * 0.0018;

  // Traveling damped splash wave packets (bouncing gently off left/right glass walls)
  for (let i = 0; i < splashes.length; i += 1) {
    const s = splashes[i];
    if (!s || s.strength <= 0.001 || s.elapsed < 0 || s.elapsed > 4.2) continue;
    const decay = Math.exp(-s.elapsed * 1.15);
    const waveSpeed = s.speed || 0.62;
    const distLeft = Math.abs(x - (s.xNorm - s.elapsed * waveSpeed));
    const distRight = Math.abs(x - (s.xNorm + s.elapsed * waveSpeed));
    // Soft reflection from left glass wall
    const reflectedX = Math.abs(s.xNorm - s.elapsed * waveSpeed);
    const distReflected = s.xNorm - s.elapsed * waveSpeed < 0 ? Math.abs(x - reflectedX) : 99;

    const envL = Math.exp(-distLeft * distLeft * 42.0);
    const envR = Math.exp(-distRight * distRight * 48.0);
    const envRef = Math.exp(-distReflected * distReflected * 38.0) * 0.55;

    const carrier = Math.sin((x - s.xNorm) * 26.0 + s.elapsed * 9.5);
    const plunge = -Math.exp(-Math.pow((x - s.xNorm) * 10.0, 2.0)) * Math.exp(-s.elapsed * 3.2) * 0.85;
    offset += (carrier * (envL + envR * 0.75 + envRef) * 0.75 + plunge) * s.strength * decay * 0.075;
  }

  // Subtle interactive pointer hover disturbance
  if (hover && hover.strength > 0.002) {
    const dx = x - hover.xNorm;
    const env = Math.exp(-dx * dx * 85.0);
    offset += Math.sin(dx * 34.0 - t * 7.2) * env * hover.strength * 0.028;
  }

  return clamp(offset, -0.11, 0.11);
}

/**
 * Persistent fluid + splash + mist/micro-bubble state that survives full-app DOM re-renders cleanly.
 */
export class WaterShaderSimulation {
  constructor(options = {}) {
    this.currentFillPct = clamp(Number(options.initialFillPct) || 0, 0, 100);
    this.targetFillPct = this.currentFillPct;
    this.fillVelocity = 0;
    this.goalGlow = this.targetFillPct >= 100 ? 1 : 0;
    this.time = 0;
    this.hasInitialized = options.initialFillPct !== undefined;

    this.splashes = [];
    this.hover = { xNorm: 0.5, strength: 0, dir: 0 };
    this.foamBurst = 0;

    this.mistDroplets = [];
    this.aeratedBubbles = [];
    this.canvasWidth = 960;
    this.canvasHeight = 124;
  }

  setTargetFillPct(nextPct, { immediate = false } = {}) {
    const clamped = clamp(Number(nextPct) || 0, 0, 100);
    this.targetFillPct = clamped;
    if (immediate || !this.hasInitialized) {
      this.currentFillPct = clamped;
      this.fillVelocity = 0;
      this.goalGlow = clamped >= 100 ? 1 : 0;
      this.hasInitialized = true;
    }
  }

  setViewportSize(w, h) {
    if (Number.isFinite(w) && w > 20) this.canvasWidth = w;
    if (Number.isFinite(h) && h > 20) this.canvasHeight = h;
  }

  getSurfaceYNorm(xNorm) {
    const base = mapFillPctToVisualHeightFrac(this.currentFillPct);
    const wave = evaluateGerstnerWaveOffset(xNorm, this.time, this.splashes, this.hover);
    return clamp(base + wave, 0.02, 0.92);
  }

  /**
   * Triggers a photorealistic pour splash:
   * - Asymmetric GLSL wave packet rolling left from x ≈ 0.78
   * - Transient lacy foam burst decaying organically over ~2.5s–3.0s
   * - Gravity-arced fine water-mist droplets + swirling underwater aerated micro-bubbles (0.8px–2.4px)
   */
  triggerPour(kind = 'glass') {
    const isBottle = kind === 'bottle';
    const isUndo = kind === 'undo';

    if (isUndo) {
      this.splashes.unshift({ xNorm: 0.65, elapsed: 0, strength: 0.34, speed: 0.52 });
      if (this.splashes.length > MAX_ACTIVE_SPLASHES) this.splashes.length = MAX_ACTIVE_SPLASHES;
      this.foamBurst = Math.max(this.foamBurst, 0.16);
      return;
    }

    const originX = isBottle ? 0.8 : 0.78;
    const strength = isBottle ? 1.15 : 0.78;
    this.splashes.unshift({ xNorm: originX, elapsed: 0, strength, speed: isBottle ? 0.68 : 0.6 });
    if (isBottle) {
      this.splashes.unshift({ xNorm: 0.72, elapsed: -0.09, strength: 0.68, speed: 0.56 });
    }
    if (this.splashes.length > MAX_ACTIVE_SPLASHES) {
      this.splashes.length = MAX_ACTIVE_SPLASHES;
    }

    // Organic lacy foam surge that dissolves naturally over ~2.5s (glass) to ~3.0s (bottle)
    this.foamBurst = clamp(this.foamBurst + (isBottle ? 0.95 : 0.68), 0, 1.15);

    const w = this.canvasWidth;
    const h = this.canvasHeight;
    const surfYNorm = this.getSurfaceYNorm(originX);
    const surfPxY = h * (1 - surfYNorm);

    // 1. Spawn fine gravity-arced water-mist spray droplets (14–20 for glass, 22–26 for bottle)
    const mistCount = isBottle ? 24 : 17;
    const maxMist = 48;
    const addMist = Math.min(mistCount, Math.max(0, maxMist - this.mistDroplets.length));
    for (let i = 0; i < addMist; i += 1) {
      const spreadX = (Math.random() - 0.52) * (isBottle ? 58 : 42);
      const vx = (Math.random() - 0.58) * (isBottle ? 125 : 95); // biased slightly leftward with the wave
      const vy = -(58 + Math.random() * (isBottle ? 85 : 64)); // upward arc in px/s
      this.mistDroplets.push({
        x: originX * w + spreadX,
        y: surfPxY - Math.random() * 4,
        vx,
        vy,
        radius: 0.85 + Math.random() * 1.25, // 0.85px–2.1px fine mist spray
        alpha: 0.55 + Math.random() * 0.35,
        age: 0,
        maxAge: 0.42 + Math.random() * 0.34,
      });
    }

    // 2. Spawn translucent swirling aerated micro-bubbles underwater (0.8px–2.4px)
    const bubbleCount = isBottle ? 30 : 19;
    const maxBubbles = 56;
    const addBubbles = Math.min(bubbleCount, Math.max(0, maxBubbles - this.aeratedBubbles.length));
    const waterDepthPx = Math.max(12, h - surfPxY);
    for (let i = 0; i < addBubbles; i += 1) {
      const xOffset = (Math.random() - 0.55) * (isBottle ? 130 : 95);
      const startDepth = 3 + Math.random() * Math.min(waterDepthPx * 0.72, 48);
      this.aeratedBubbles.push({
        x: clamp(originX * w + xOffset, 8, w - 8),
        y: clamp(surfPxY + startDepth, surfPxY + 2, h - 3),
        vx: (Math.random() - 0.65) * 32, // turbulent underwater swirl
        vy: 14 + Math.random() * 24, // initial downward plunge before buoyancy lifts
        buoyancy: -(22 + Math.random() * 26),
        radius: 0.8 + Math.random() * 1.6, // 0.8px–2.4px fine aerated bubbles
        alpha: 0.22 + Math.random() * 0.32,
        age: 0,
        maxAge: 0.85 + Math.random() * 1.25,
        swirlPhase: Math.random() * Math.PI * 2,
      });
    }
  }

  /**
   * Gentle welcoming settle ripple when re-enabling the water shader animation.
   */
  triggerWelcomeRipple() {
    this.splashes.unshift({ xNorm: 0.5, elapsed: 0, strength: 0.42, speed: 0.56 });
    if (this.splashes.length > MAX_ACTIVE_SPLASHES) {
      this.splashes.length = MAX_ACTIVE_SPLASHES;
    }
    this.foamBurst = Math.max(this.foamBurst, 0.2);
  }

  /**
   * Gentle, classy pointer glide disturbance across the water surface.
   */
  disturbPointer(normalizedX, pointerSpeedPxPerSec) {
    const speedNorm = clamp(Math.abs(pointerSpeedPxPerSec) / 900, 0, 1);
    if (speedNorm < 0.025) return;
    this.hover.xNorm = clamp(normalizedX, 0.02, 0.98);
    this.hover.strength = clamp(Math.max(this.hover.strength, 0.22 + speedNorm * 0.68), 0, 0.92);
    this.hover.dir = pointerSpeedPxPerSec >= 0 ? 1 : -1;
  }

  /**
   * Advances fill spring, splash packets, transient foam decay, mist arcs, and aerated micro-bubbles.
   */
  step(dtSec = 1 / 60) {
    const dt = clamp(Number(dtSec) || 1 / 60, 0.001, 0.05);
    const stepScale = dt * 60;
    this.time += dt;

    // 1. Smooth weighty fill spring toward targetFillPct
    const fillDiff = this.targetFillPct - this.currentFillPct;
    const fillAccel = fillDiff * 0.095;
    this.fillVelocity = (this.fillVelocity + fillAccel * stepScale) * Math.pow(0.77, stepScale);
    this.currentFillPct = clamp(this.currentFillPct + this.fillVelocity * stepScale, 0, 100);
    if (Math.abs(fillDiff) < 0.04 && Math.abs(this.fillVelocity) < 0.04) {
      this.currentFillPct = this.targetFillPct;
      this.fillVelocity = 0;
    }

    // Smoothly blend 100% goal luminous emerald-aqua subsurface glow
    const goalTarget = this.targetFillPct >= 100 ? 1 : 0;
    this.goalGlow += (goalTarget - this.goalGlow) * Math.min(1, dt * 3.5);

    // 2. Advance splash wave packets & prune decayed ones
    const activeSplashes = [];
    for (let i = 0; i < this.splashes.length; i += 1) {
      const s = this.splashes[i];
      s.elapsed += dt;
      if (s.elapsed < 4.2) {
        activeSplashes.push(s);
      }
    }
    this.splashes = activeSplashes;

    // 3. Smoothly decay hover ripple and organic splash foam burst (~2.5s–3.0s)
    this.hover.strength *= Math.pow(0.91, stepScale);
    if (this.hover.strength < 0.002) this.hover.strength = 0;

    this.foamBurst *= Math.exp(-dt * 0.85);
    if (this.foamBurst < 0.004) this.foamBurst = 0;

    // 4. Advance gravity-arced water-mist spray droplets
    const w = this.canvasWidth;
    const h = this.canvasHeight;
    const nextMist = [];
    for (let i = 0; i < this.mistDroplets.length; i += 1) {
      const d = this.mistDroplets[i];
      d.age += dt;
      d.vy += 290 * dt; // realistic downward gravity arc
      d.vx *= Math.pow(0.985, stepScale);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      const surfY = h * (1 - this.getSurfaceYNorm(d.x / Math.max(1, w)));
      const fellBackIn = d.vy > 0 && d.y >= surfY + 1;
      if (d.age < d.maxAge && !fellBackIn && d.x >= -4 && d.x <= w + 4 && d.y >= 2) {
        nextMist.push(d);
      }
    }
    this.mistDroplets = nextMist;

    // 5. Advance swirling translucent aerated micro-bubbles underwater (dissolve organically)
    const nextBubbles = [];
    for (let i = 0; i < this.aeratedBubbles.length; i += 1) {
      const b = this.aeratedBubbles[i];
      b.age += dt;
      b.swirlPhase += dt * 4.8;
      // Underwater drag + gentle buoyancy + turbulent horizontal swirl
      b.vx = b.vx * Math.pow(0.95, stepScale) + Math.sin(b.swirlPhase) * 14 * dt;
      b.vy = b.vy * Math.pow(0.94, stepScale) + b.buoyancy * dt;
      b.x = clamp(b.x + b.vx * dt, 4, w - 4);
      b.y += b.vy * dt;
      const surfY = h * (1 - this.getSurfaceYNorm(b.x / Math.max(1, w)));
      // Strictly keep aerated bubbles underwater; dissolve at the moving surface
      if (b.age < b.maxAge && b.y > surfY + b.radius + 1 && b.y < h - 1) {
        nextBubbles.push(b);
      }
    }
    this.aeratedBubbles = nextBubbles;
  }

  getActiveSplashEnergy() {
    let e = this.hover.strength;
    for (let i = 0; i < this.splashes.length; i += 1) {
      const s = this.splashes[i];
      if (s.elapsed >= 0) {
        e += s.strength * Math.exp(-s.elapsed * 1.15);
      }
    }
    return e;
  }
}

const VERTEX_SHADER_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision highp float;

varying vec2 vUv;

uniform vec2 uResolution;
uniform float uTime;
uniform float uFillFrac;
uniform float uDarkMode;
uniform float uGoalReached;
uniform vec4 uSplash0;
uniform vec4 uSplash1;
uniform vec4 uSplash2;
uniform vec3 uHover;
uniform float uFoamBurst;

// Fast deterministic 2D hash & smooth value noise
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 4-octave procedural FBM for organic lacy sea-foam & surface micro-texture
float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    value += amp * vnoise(p);
    p = rot * p * 2.07 + vec2(13.1, 7.7);
    amp *= 0.5;
  }
  return value;
}

// Cellular Voronoi caustic web (bright sharp filaments at cell ridges)
float voronoiCaustic(vec2 p, float t) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md1 = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.42 * sin(t * 1.15 + 6.2831 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  float edge = sqrt(md2) - sqrt(md1);
  return pow(clamp(1.0 - edge * 1.75, 0.0, 1.0), 3.4);
}

float evalSplashPacket(float x, vec4 sp) {
  float strength = sp.z;
  float elapsed = sp.y;
  if (strength <= 0.001 || elapsed < 0.0 || elapsed > 4.2) return 0.0;
  float origin = sp.x;
  float spd = sp.w;
  float decay = exp(-elapsed * 1.15);

  float dL = x - (origin - elapsed * spd);
  float dR = x - (origin + elapsed * spd);
  float refX = abs(origin - elapsed * spd);
  float dRef = (origin - elapsed * spd < 0.0) ? (x - refX) : 9.0;

  float envL = exp(-dL * dL * 42.0);
  float envR = exp(-dR * dR * 48.0);
  float envRef = exp(-dRef * dRef * 38.0) * 0.55;

  float carrier = sin((x - origin) * 26.0 + elapsed * 9.5);
  float plunge = -exp(-pow((x - origin) * 10.0, 2.0)) * exp(-elapsed * 3.2) * 0.85;
  return (carrier * (envL + envR * 0.75 + envRef) * 0.75 + plunge) * strength * decay * 0.075;
}

// 5-octave asymmetric Gerstner + FBM choppy wave height
float getSurfaceY(float x, float t) {
  float w1 = pow(0.5 + 0.5 * sin(x * 7.2 - t * 1.45), 1.65) - 0.38;
  float w2 = pow(0.5 + 0.5 * sin(x * 13.4 + t * 1.92 + 1.1), 1.60) - 0.38;
  float w3 = pow(0.5 + 0.5 * sin(x * 21.8 - t * 2.55 + 2.4), 1.55) - 0.39;
  float w4 = sin(x * 34.5 + t * 3.15 + 0.7) * 0.5;
  float w5 = cos(x * 52.0 - t * 3.85 + 1.9) * 0.5;
  float chop = (vnoise(vec2(x * 16.0 - t * 0.9, t * 0.35)) - 0.5) * 0.011;

  float offset =
    w1 * 0.017 +
    w2 * 0.011 +
    w3 * 0.0065 +
    w4 * 0.0032 +
    w5 * 0.0018 +
    chop;

  offset += evalSplashPacket(x, uSplash0);
  offset += evalSplashPacket(x, uSplash1);
  offset += evalSplashPacket(x, uSplash2);

  if (uHover.y > 0.002) {
    float dx = x - uHover.x;
    float hEnv = exp(-dx * dx * 85.0);
    offset += sin(dx * 34.0 - t * 7.2) * hEnv * uHover.y * 0.028;
  }

  return clamp(uFillFrac + clamp(offset, -0.11, 0.11), 0.025, 0.91);
}

// 3D receding water surface ripple height for perspective top ribbon normals
float surfacePlaneRipple(vec2 p, float t) {
  float h = 0.0;
  h += sin(p.x * 6.5 - t * 1.8 + p.y * 2.2) * 0.35;
  h += cos(p.x * 12.2 + t * 2.3 - p.y * 4.8) * 0.22;
  h += sin((p.x + p.y * 0.8) * 19.5 - t * 3.1) * 0.12;
  h += (fbm(p * 3.2 + vec2(-t * 0.42, t * 0.28)) - 0.5) * 0.45;
  return h;
}

void main() {
  vec2 uv = vUv; // y = 0 at bottom, y = 1 at top
  float aspect = uResolution.x / max(1.0, uResolution.y);
  float t = uTime;

  // Front cross-section wave height & local slope (analytical central difference)
  float eps = 0.004;
  float frontY = getSurfaceY(uv.x, t);
  float frontYL = getSurfaceY(uv.x - eps, t);
  float frontYR = getSurfaceY(uv.x + eps, t);
  float waveSlope = (frontYR - frontYL) / (2.0 * eps);
  float crestFactor = clamp((frontY - uFillFrac) * 16.0 + 0.42, 0.0, 1.0);

  // Subtle 3D perspective top surface ribbon receding behind front glass pane
  float ribbonHeight = mix(0.055, 0.135, clamp((uFillFrac - 0.06) / 0.72, 0.0, 1.0));
  float backY = frontY + ribbonHeight + sin(uv.x * 5.2 + t * 0.85) * 0.005;

  // Smooth pixel-accurate anti-aliased masks
  float pxY = 1.35 / max(1.0, uResolution.y);
  float inBody = smoothstep(frontY + pxY, frontY - pxY, uv.y);
  float inRibbon = smoothstep(frontY - pxY, frontY + pxY, uv.y) * smoothstep(backY + pxY * 3.0, backY - pxY * 2.0, uv.y);

  vec3 finalColor = vec3(0.0);
  float finalAlpha = 0.0;

  // =========================================================================
  // A. SUBMERGED WATER BODY: Deep Emerald-Teal + Subsurface Scattering + Caustics
  // =========================================================================
  if (inBody > 0.001) {
    float depthFrac = clamp((frontY - uv.y) / max(0.08, frontY), 0.0, 1.0);
    float nearSurface = exp(-depthFrac * 3.4);

    // Dark Mode Obsidian Emerald-Teal Palette vs Light Mode Crystal-Spring Palette
    vec3 darkDeep = vec3(0.015, 0.085, 0.125);
    vec3 darkMid = vec3(0.030, 0.240, 0.320);
    vec3 darkSSS = vec3(0.080, 0.560, 0.620);

    vec3 lightDeep = vec3(0.055, 0.440, 0.620);
    vec3 lightMid = vec3(0.085, 0.585, 0.715);
    vec3 lightSSS = vec3(0.180, 0.780, 0.820);

    vec3 colDeep = mix(lightDeep, darkDeep, uDarkMode);
    vec3 colMid = mix(lightMid, darkMid, uDarkMode);
    vec3 colSSS = mix(lightSSS, darkSSS, uDarkMode);

    // Smooth Beer-Lambert style vertical depth absorption
    vec3 waterCol = mix(colMid, colDeep, pow(depthFrac, 0.78));

    // Backlit Subsurface Scattering (SSS): light passes through thin ridges & crests
    float sssNoise = fbm(vec2(uv.x * aspect * 2.2 - t * 0.28, uv.y * 4.5 - t * 0.18));
    float sssMask = nearSurface * (0.42 + 0.58 * crestFactor) * (0.65 + 0.55 * sssNoise);
    sssMask *= (1.0 + uGoalReached * 0.28 + abs(waveSlope) * 0.35);
    waterCol = mix(waterCol, colSSS, clamp(sssMask * 0.62, 0.0, 0.82));

    // Dual-layer domain-warped Voronoi Underwater Caustic Webs
    vec2 cUv = vec2(uv.x * aspect * 2.6, uv.y * 3.1);
    vec2 warp = vec2(
      sin(cUv.y * 2.1 + t * 0.9 + waveSlope * 1.4),
      cos(cUv.x * 1.8 - t * 0.75)
    ) * 0.26;
    float c1 = voronoiCaustic(cUv * 1.35 + warp + vec2(-t * 0.22, t * 0.10), t * 0.95);
    float c2 = voronoiCaustic(cUv * 2.25 - warp * 0.8 + vec2(t * 0.16, -t * 0.14), t * 1.25);
    float caustics = (c1 * 0.65 + c2 * 0.48) * exp(-depthFrac * 1.65);
    float causticBoost = mix(0.24, 0.34, uDarkMode) * (1.0 + uGoalReached * 0.25 + uFoamBurst * 0.35);

    vec3 causticTint = mix(vec3(0.68, 0.96, 1.0), vec3(0.32, 0.88, 0.94), uDarkMode);
    waterCol += causticTint * caustics * causticBoost;

    // Subtle organic submerged foam wisps right beneath active splash crests
    float subFoamBand = exp(-pow((frontY - uv.y) * 28.0, 2.0));
    float subFoamNoise = fbm(vec2(uv.x * aspect * 7.5 - t * 0.45, (frontY - uv.y) * 26.0 + t * 0.3));
    float subFoam = smoothstep(0.54 - uFoamBurst * 0.18, 0.82, subFoamNoise) * subFoamBand * (0.28 + uFoamBurst * 0.65);
    waterCol = mix(waterCol, mix(vec3(0.92, 0.99, 1.0), vec3(0.62, 0.92, 0.96), uDarkMode), subFoam * 0.48);

    // Subtle smoked glass side/bottom internal depth vignette (Dark Mode)
    float sideVig = smoothstep(0.0, 0.08, uv.x) * smoothstep(1.0, 0.92, uv.x);
    float botVig = mix(0.76, 1.0, smoothstep(0.0, 0.25, uv.y));
    waterCol *= mix(1.0, (0.78 + 0.22 * sideVig) * botVig, uDarkMode);

    float bodyAlpha = mix(
      mix(0.22, 0.30, depthFrac), // airy translucent crystal-spring in Light Mode
      mix(0.76, 0.92, depthFrac), // deep rich smoky obsidian-emerald in Dark Mode
      uDarkMode
    );

    finalColor += waterCol * inBody;
    finalAlpha = max(finalAlpha, bodyAlpha * inBody);
  }

  // =========================================================================
  // B. 3D PERSPECTIVE TOP WATER SURFACE RIBBON (Receding Rippled Plane)
  // =========================================================================
  if (inRibbon > 0.001) {
    float zDepth = clamp((uv.y - frontY) / max(0.015, backY - frontY), 0.0, 1.0);
    // Perspective foreshortening: water compresses and widens subtly toward back glass wall
    float perspScale = 1.0 + zDepth * 0.85;
    vec2 planeUv = vec2((uv.x - 0.5) * aspect * perspScale, zDepth * 3.8 + t * 0.32);

    // Compute analytical 3D ripple normal on receding surface plane
    float dn = 0.035;
    float hC = surfacePlaneRipple(planeUv, t);
    float hX = surfacePlaneRipple(planeUv + vec2(dn, 0.0), t);
    float hZ = surfacePlaneRipple(planeUv + vec2(0.0, dn), t);
    vec3 N = normalize(vec3((hC - hX) * 2.1, 1.0, (hC - hZ) * 2.6));

    // Add interactive hover ripple tilt to surface normal
    if (uHover.y > 0.002) {
      float dx = uv.x - uHover.x;
      float hEnv = exp(-dx * dx * 60.0);
      N = normalize(N + vec3(cos(dx * 36.0 - t * 8.0) * hEnv * uHover.y * 0.55, 0.0, 0.0));
    }

    vec3 V = normalize(vec3(0.0, 0.36, 0.93));
    vec3 L = normalize(vec3(0.32, 0.78, 0.54));
    vec3 H = normalize(L + V);

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    float specBroad = pow(max(dot(N, H), 0.0), 22.0);
    float specGlint = pow(max(dot(N, H), 0.0), 96.0);

    vec3 ribbonBaseDark = mix(vec3(0.045, 0.34, 0.42), vec3(0.012, 0.07, 0.11), pow(zDepth, 0.72));
    vec3 ribbonBaseLight = mix(vec3(0.14, 0.66, 0.78), vec3(0.45, 0.82, 0.92), zDepth);
    vec3 ribbonCol = mix(ribbonBaseLight, ribbonBaseDark, uDarkMode);

    vec3 skyReflect = mix(vec3(0.84, 0.97, 1.0), vec3(0.24, 0.72, 0.84), uDarkMode);
    ribbonCol = mix(ribbonCol, skyReflect, clamp(fresnel * 0.52 + specBroad * 0.34, 0.0, 0.82));

    // Crisp sunlit micro-glint sparkles on tilted wave facets
    float glintSparkle = smoothstep(0.32, 0.88, specGlint) * (0.75 + uGoalReached * 0.45);
    ribbonCol += vec3(0.86, 0.98, 1.0) * glintSparkle * mix(0.65, 0.95, uDarkMode);

    // Fade ribbon organically into dark glass back wall so there is NO hard back outline
    float backFade = smoothstep(1.0, 0.12, zDepth);
    float ribbonAlpha = backFade * mix(0.26, 0.62, uDarkMode);

    finalColor = mix(finalColor, ribbonCol, inRibbon * backFade);
    finalAlpha = clamp(finalAlpha + ribbonAlpha * inRibbon, 0.0, 0.94);
  }

  // =========================================================================
  // C. ORGANIC FEATHERED LACY FOAM & CONTACT GLINTS (Zero Hard Vector Stroke)
  // =========================================================================
  float distToSurface = abs(uv.y - frontY);
  float foamSpread = 0.016 + uFoamBurst * 0.024 + clamp(abs(waveSlope) * 0.012, 0.0, 0.014);
  float foamProximity = exp(-pow(distToSurface / max(0.005, foamSpread), 2.0));

  if (foamProximity > 0.01) {
    // High-frequency lacy organic sea-foam FBM pattern
    vec2 fUv = vec2(uv.x * aspect * 9.5 - t * 0.55, (uv.y - frontY) * 42.0 + t * 0.25);
    float lacy = fbm(fUv);
    float fineLace = vnoise(fUv * 2.6 + vec2(t * 0.8, -t * 0.4));
    float laceMask = smoothstep(0.56 - uFoamBurst * 0.22 - crestFactor * 0.10, 0.84, lacy * 0.72 + fineLace * 0.35);

    // Natural delicate crest foam + richer transient foam right after pour splash
    float foamStrength = foamProximity * laceMask * (0.24 + crestFactor * 0.28 + uFoamBurst * 0.72);
    // Tiny discontinuous optical meniscus sparkles along moving peaks (NOT a continuous cartoon line)
    float facetSparkle =
      exp(-pow(distToSurface * 145.0, 2.0)) *
      smoothstep(0.62, 0.92, vnoise(vec2(uv.x * aspect * 22.0 - t * 1.8, t * 0.9))) *
      (0.32 + crestFactor * 0.42 + uGoalReached * 0.25);

    vec3 foamCol = mix(vec3(0.95, 0.99, 1.0), vec3(0.76, 0.95, 0.98), uDarkMode);
    float overlayAmt = clamp(foamStrength * 0.68 + facetSparkle * 0.58, 0.0, 0.85);
    finalColor = mix(finalColor, foamCol, overlayAmt);
    finalAlpha = clamp(finalAlpha + overlayAmt * 0.45, 0.0, 0.96);
  }

  gl_FragColor = vec4(finalColor, finalAlpha);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createWaterProgram(gl) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/**
 * Plays a tiny, soothing procedural Web Audio API water droplet/bloop tone.
 * Strictly invoked from user clicks and wrapped in try/catch for silent fallback.
 */
let sharedAudioCtx = null;
export function playWaterDropletSound(kind = 'glass') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const now = sharedAudioCtx.currentTime;

    const triggerDrop = (startTime, startHz, peakHz, duration, peakGain) => {
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startHz, startTime);
      osc.frequency.exponentialRampToValueAtTime(peakHz, startTime + duration * 0.82);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.01);
    };

    if (kind === 'bottle') {
      triggerDrop(now, 320, 640, 0.11, 0.042);
      triggerDrop(now + 0.075, 420, 860, 0.12, 0.036);
    } else {
      triggerDrop(now, 390, 780, 0.11, 0.04);
    }
  } catch {
    // Ignore audio errors on restricted devices/headless browsers
  }
}

/**
 * Manages the photorealistic WebGL GLSL canvas + 2D transient spray/micro-bubble overlay,
 * ResizeObserver, IntersectionObserver, document.hidden pause, context-loss recovery, and fallback.
 */
export class WebGLWaterController {
  constructor() {
    this.sim = new WaterShaderSimulation();
    this.webglCanvas = null;
    this.sprayCanvas = null;
    this.hostCard = null;

    this.gl = null;
    this.program = null;
    this.uniforms = null;
    this.quadBuffer = null;
    this.sprayCtx = null;
    this.fallbackCtx = null;
    this.rendererMode = 'none'; // 'webgl' | 'fallback-2d' | 'none'

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.rafId = null;
    this.lastFrameTime = 0;
    this.isDark = true;
    this.docHidden = false;
    this.inViewport = true;

    this.resizeObserver = null;
    this.intersectionObserver = null;
    this.visibilityHandler = null;
    this.contextLostHandler = null;
    this.contextRestoredHandler = null;
  }

  attach(webglCanvas, sprayCanvas, hostCard, { targetFillPct, isDark }) {
    this.detach();
    this.webglCanvas = webglCanvas;
    this.sprayCanvas = sprayCanvas;
    this.hostCard = hostCard;
    this.isDark = Boolean(isDark);

    const isFirstAttach = !this.sim.hasInitialized;
    this.sim.setTargetFillPct(targetFillPct, { immediate: isFirstAttach });

    this.sprayCtx = sprayCanvas ? sprayCanvas.getContext('2d') : null;
    this.initWebGLContext();

    this.resize();
    if (typeof ResizeObserver !== 'undefined' && webglCanvas) {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(webglCanvas);
    }

    if (typeof IntersectionObserver !== 'undefined' && hostCard) {
      this.inViewport = true;
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          this.inViewport = entry ? entry.isIntersecting : true;
          this.syncLoopState();
        },
        { threshold: 0.01 }
      );
      this.intersectionObserver.observe(hostCard);
    }

    if (typeof document !== 'undefined') {
      this.docHidden = Boolean(document.hidden);
      this.visibilityHandler = () => {
        this.docHidden = Boolean(document.hidden);
        this.syncLoopState();
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    this.renderFrame();
    this.syncLoopState();
  }

  initWebGLContext() {
    if (!this.webglCanvas) return;
    const opts = {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: 'default',
    };
    const gl =
      this.webglCanvas.getContext('webgl2', opts) ||
      this.webglCanvas.getContext('webgl', opts) ||
      this.webglCanvas.getContext('experimental-webgl', opts);

    if (gl) {
      const program = createWaterProgram(gl);
      if (program) {
        this.gl = gl;
        this.program = program;
        this.rendererMode = 'webgl';

        const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
        this.quadBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

        const aPos = gl.getAttribLocation(program, 'aPos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        this.uniforms = {
          uResolution: gl.getUniformLocation(program, 'uResolution'),
          uTime: gl.getUniformLocation(program, 'uTime'),
          uFillFrac: gl.getUniformLocation(program, 'uFillFrac'),
          uDarkMode: gl.getUniformLocation(program, 'uDarkMode'),
          uGoalReached: gl.getUniformLocation(program, 'uGoalReached'),
          uSplash0: gl.getUniformLocation(program, 'uSplash0'),
          uSplash1: gl.getUniformLocation(program, 'uSplash1'),
          uSplash2: gl.getUniformLocation(program, 'uSplash2'),
          uHover: gl.getUniformLocation(program, 'uHover'),
          uFoamBurst: gl.getUniformLocation(program, 'uFoamBurst'),
        };

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        this.contextLostHandler = (e) => {
          e.preventDefault();
          this.stopLoop();
        };
        this.contextRestoredHandler = () => {
          this.initWebGLContext();
          this.resize();
          this.syncLoopState();
        };
        this.webglCanvas.addEventListener('webglcontextlost', this.contextLostHandler, false);
        this.webglCanvas.addEventListener('webglcontextrestored', this.contextRestoredHandler, false);

        if (this.hostCard) {
          this.hostCard.setAttribute('data-renderer', 'webgl');
        }
        return;
      }
    }

    // Graceful 2D fallback if WebGL context is unavailable on a device
    this.gl = null;
    this.program = null;
    this.fallbackCtx = this.webglCanvas.getContext('2d');
    this.rendererMode = 'fallback-2d';
    if (this.hostCard) {
      this.hostCard.setAttribute('data-renderer', 'fallback-2d');
    }
  }

  detach() {
    this.stopLoop();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect();
      this.intersectionObserver = null;
    }
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.webglCanvas && this.contextLostHandler) {
      this.webglCanvas.removeEventListener('webglcontextlost', this.contextLostHandler, false);
      this.contextLostHandler = null;
    }
    if (this.webglCanvas && this.contextRestoredHandler) {
      this.webglCanvas.removeEventListener('webglcontextrestored', this.contextRestoredHandler, false);
      this.contextRestoredHandler = null;
    }
    if (this.gl) {
      if (this.quadBuffer) {
        this.gl.deleteBuffer(this.quadBuffer);
        this.quadBuffer = null;
      }
      if (this.program) {
        this.gl.deleteProgram(this.program);
        this.program = null;
      }
      this.gl = null;
    }
    this.uniforms = null;
    this.webglCanvas = null;
    this.sprayCanvas = null;
    this.sprayCtx = null;
    this.fallbackCtx = null;
    this.hostCard = null;
    this.rendererMode = 'none';
  }

  resize() {
    if (!this.webglCanvas) return;
    const rect = this.webglCanvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.width === w && this.height === h && this.dpr === dpr) return;

    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.sim.setViewportSize(w, h);

    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    this.webglCanvas.width = pw;
    this.webglCanvas.height = ph;
    if (this.sprayCanvas) {
      this.sprayCanvas.width = pw;
      this.sprayCanvas.height = ph;
    }
    if (this.gl) {
      this.gl.viewport(0, 0, pw, ph);
    }
  }

  syncLoopState() {
    const shouldPause = this.docHidden || !this.inViewport;
    if (this.hostCard) {
      this.hostCard.setAttribute('data-paused', shouldPause ? 'true' : 'false');
    }
    if (shouldPause) {
      this.stopLoop();
    } else {
      this.startLoop();
    }
  }

  startLoop() {
    if (this.rafId !== null || !this.webglCanvas) return;
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      if (!this.webglCanvas || this.docHidden || !this.inViewport) {
        this.rafId = null;
        return;
      }
      const dtSec = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      this.sim.step(dtSec);
      this.renderFrame();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  renderFrame() {
    const w = this.width;
    const h = this.height;
    if (w <= 1 || h <= 1) return;

    const fillFrac = mapFillPctToVisualHeightFrac(this.sim.currentFillPct);

    if (this.hostCard) {
      this.hostCard.setAttribute('data-visual-fill-pct', String(Math.round(fillFrac * 100)));
      this.hostCard.setAttribute('data-wave-energy', this.sim.getActiveSplashEnergy().toFixed(2));
      this.hostCard.setAttribute(
        'data-active-particles',
        String(this.sim.mistDroplets.length + this.sim.aeratedBubbles.length)
      );
    }

    if (this.rendererMode === 'webgl' && this.gl && this.program && this.uniforms) {
      this.renderWebGL(fillFrac);
    } else if (this.fallbackCtx) {
      this.renderFallback2D(fillFrac);
    }

    if (this.sprayCtx) {
      this.renderSprayAndMicroBubbles();
    }
  }

  renderWebGL(fillFrac) {
    const gl = this.gl;
    const u = this.uniforms;
    if (gl.isContextLost()) return;

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);

    gl.uniform2f(u.uResolution, this.width * this.dpr, this.height * this.dpr);
    gl.uniform1f(u.uTime, this.sim.time);
    gl.uniform1f(u.uFillFrac, fillFrac);
    gl.uniform1f(u.uDarkMode, this.isDark ? 1.0 : 0.0);
    gl.uniform1f(u.uGoalReached, this.sim.goalGlow);

    const s0 = this.sim.splashes[0];
    const s1 = this.sim.splashes[1];
    const s2 = this.sim.splashes[2];
    gl.uniform4f(u.uSplash0, s0 ? s0.xNorm : 0, s0 ? s0.elapsed : -1, s0 ? s0.strength : 0, s0 ? s0.speed : 0.6);
    gl.uniform4f(u.uSplash1, s1 ? s1.xNorm : 0, s1 ? s1.elapsed : -1, s1 ? s1.strength : 0, s1 ? s1.speed : 0.6);
    gl.uniform4f(u.uSplash2, s2 ? s2.xNorm : 0, s2 ? s2.elapsed : -1, s2 ? s2.strength : 0, s2 ? s2.speed : 0.6);

    gl.uniform3f(u.uHover, this.sim.hover.xNorm, this.sim.hover.strength, this.sim.hover.dir);
    gl.uniform1f(u.uFoamBurst, this.sim.foamBurst);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  renderFallback2D(fillFrac) {
    const ctx = this.fallbackCtx;
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.beginPath();
    const cols = 64;
    for (let i = 0; i <= cols; i += 1) {
      const u = i / cols;
      const y = h * (1 - this.sim.getSurfaceYNorm(u));
      if (i === 0) ctx.moveTo(0, y);
      else ctx.lineTo(u * w, y);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, h * (1 - fillFrac), 0, h);
    if (this.isDark) {
      grad.addColorStop(0, 'rgba(20, 143, 158, 0.34)');
      grad.addColorStop(0.35, 'rgba(8, 61, 82, 0.62)');
      grad.addColorStop(1, 'rgba(4, 22, 32, 0.88)');
    } else {
      grad.addColorStop(0, 'rgba(13, 148, 136, 0.16)');
      grad.addColorStop(1, 'rgba(2, 132, 199, 0.24)');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
  }

  renderSprayAndMicroBubbles() {
    const ctx = this.sprayCtx;
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const hasMist = this.sim.mistDroplets.length > 0;
    const hasBubbles = this.sim.aeratedBubbles.length > 0;
    if (!hasMist && !hasBubbles) {
      ctx.restore();
      return;
    }

    const isDark = this.isDark;

    // 1. Swirling fine aerated micro-bubbles underwater (0.8px–2.4px, dissolving softly)
    for (let i = 0; i < this.sim.aeratedBubbles.length; i += 1) {
      const b = this.sim.aeratedBubbles[i];
      const lifeRatio = 1 - b.age / b.maxAge;
      const alpha = b.alpha * lifeRatio * lifeRatio;
      if (alpha <= 0.015) continue;

      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fillStyle = isDark
        ? `rgba(186, 240, 248, ${alpha * 0.22})`
        : `rgba(255, 255, 255, ${alpha * 0.42})`;
      ctx.fill();
      ctx.strokeStyle = isDark
        ? `rgba(165, 243, 252, ${alpha * 0.72})`
        : `rgba(14, 116, 144, ${alpha * 0.45})`;
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }

    // 2. Gravity-arced fine translucent water-mist droplets above the splash point
    for (let i = 0; i < this.sim.mistDroplets.length; i += 1) {
      const d = this.sim.mistDroplets[i];
      const lifeRatio = 1 - d.age / d.maxAge;
      const alpha = d.alpha * lifeRatio;
      if (alpha <= 0.02) continue;

      const grad = ctx.createRadialGradient(
        d.x - d.radius * 0.25,
        d.y - d.radius * 0.25,
        0.1,
        d.x,
        d.y,
        d.radius * 1.15
      );
      if (isDark) {
        grad.addColorStop(0, `rgba(236, 254, 255, ${alpha})`);
        grad.addColorStop(0.6, `rgba(103, 232, 249, ${alpha * 0.45})`);
        grad.addColorStop(1, 'rgba(14, 116, 144, 0)');
      } else {
        grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
        grad.addColorStop(0.6, `rgba(56, 189, 248, ${alpha * 0.55})`);
        grad.addColorStop(1, 'rgba(2, 132, 199, 0)');
      }

      ctx.beginPath();
      ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    ctx.restore();
  }
}
