// src/utils/waterPhysicsEngine.js
// Refined 72-column 1D shallow-water spring-column fluid simulation + hollow glass micro-bubbles
// + smoky obsidian-glass DPR-scaled HTML5 Canvas renderer for NutriSense's Daily Hydration card.

export const WATER_COLUMN_COUNT = 72;
export const WATER_SPRING_TENSION = 0.032;
export const WATER_SPRING_DAMPING = 0.045;
export const WATER_WAVE_SPREAD = 0.19;
export const WATER_PROPAGATION_PASSES = 5;

// Map 0%..100% daily hydration onto 5%..78% visual height inside the card vessel
// so 100% goal leaves ~22% calm obsidian glass headroom at the top.
export const WATER_VISUAL_MIN_FRAC = 0.05;
export const WATER_VISUAL_MAX_FRAC = 0.78;
export const BUBBLE_POP_DURATION_SEC = 0.18;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function mapFillPctToVisualHeightFrac(fillPct) {
  const pct = clamp(Number(fillPct) || 0, 0, 100);
  return WATER_VISUAL_MIN_FRAC + (pct / 100) * (WATER_VISUAL_MAX_FRAC - WATER_VISUAL_MIN_FRAC);
}

export class WaterFluidSimulation {
  constructor(options = {}) {
    this.columnCount = options.columnCount || WATER_COLUMN_COUNT;
    this.tension = options.tension ?? WATER_SPRING_TENSION;
    this.damping = options.damping ?? WATER_SPRING_DAMPING;
    this.spread = options.spread ?? WATER_WAVE_SPREAD;
    this.passes = options.passes ?? WATER_PROPAGATION_PASSES;

    this.columns = Array.from({ length: this.columnCount }, () => ({
      height: 0,
      velocity: 0,
    }));
    this.leftDeltas = new Float64Array(this.columnCount);
    this.rightDeltas = new Float64Array(this.columnCount);

    this.currentFillPct = clamp(Number(options.initialFillPct) || 0, 0, 100);
    this.targetFillPct = this.currentFillPct;
    this.fillVelocity = 0;

    this.isGoalReached = this.targetFillPct >= 100;
    this.time = 0;
    this.surfaceRefHeightPx = 116;
    this.bubbles = [];
    this.pops = [];
    this.ambientBubbleCooldown = 0;
    this.hasInitialized = options.initialFillPct !== undefined;
  }

  setTargetFillPct(nextPct, { immediate = false } = {}) {
    const clamped = clamp(Number(nextPct) || 0, 0, 100);
    this.targetFillPct = clamped;
    this.isGoalReached = clamped >= 100;
    if (immediate || !this.hasInitialized) {
      this.currentFillPct = clamped;
      this.fillVelocity = 0;
      this.hasInitialized = true;
    }
  }

  setReferenceHeightPx(heightPx) {
    if (Number.isFinite(heightPx) && heightPx >= 40) {
      this.surfaceRefHeightPx = heightPx;
    }
  }

  /**
   * Injects a smooth Gaussian-weighted vertical velocity impulse across neighboring columns.
   * normalizedX in [0, 1], strength > 0 pushes downward (pour), < 0 lifts upward.
   */
  splashAt(normalizedX, strength, radiusColumns = 3, maxVelocity = 16) {
    const n = this.columnCount;
    const center = clamp(Math.round(normalizedX * (n - 1)), 0, n - 1);
    const span = Math.max(1, Math.round(radiusColumns));
    for (let offset = -span; offset <= span; offset += 1) {
      const idx = center + offset;
      if (idx < 0 || idx >= n) continue;
      const falloff = Math.cos((offset / (span + 1)) * (Math.PI * 0.5));
      const weight = falloff * falloff;
      this.columns[idx].velocity = clamp(
        this.columns[idx].velocity + strength * weight,
        -maxVelocity,
        maxVelocity
      );
    }
  }

  /**
   * Spawns translucent hollow glass micro-bubbles strictly inside the water volume.
   */
  spawnBubbles(count, { centerX = 0.78, spreadX = 0.2, speedScale = 1, ambient = false } = {}) {
    const maxTotal = 46;
    const toAdd = Math.min(count, Math.max(0, maxTotal - this.bubbles.length));
    const visualFrac = mapFillPctToVisualHeightFrac(this.currentFillPct);
    const maxSpawnYNorm = Math.max(0.02, visualFrac * 0.55);

    for (let i = 0; i < toAdd; i += 1) {
      const xNorm = ambient
        ? 0.05 + Math.random() * 0.9
        : clamp(centerX + (Math.random() - 0.5) * spreadX, 0.04, 0.96);
      // Hollow glass bubble radii: 1.4px - 3.8px
      const radius = ambient
        ? 1.4 + Math.random() * 1.9
        : 1.4 + Math.random() * 2.4;
      // yNorm: 0 is bottom of vessel, 1 is top of vessel
      const yNorm = ambient
        ? 0.015 + Math.random() * Math.min(0.06, maxSpawnYNorm)
        : 0.02 + Math.random() * maxSpawnYNorm;
      this.bubbles.push({
        xNorm,
        yNorm,
        radius,
        riseSpeed: (0.12 + Math.random() * 0.14) * speedScale,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleFreq: 2.0 + Math.random() * 2.2,
        wobbleAmp: 0.0028 + Math.random() * 0.0052,
        alpha: ambient ? 0.65 + Math.random() * 0.3 : 0.75 + Math.random() * 0.25,
        ambient,
      });
    }
  }

  /**
   * Tactile pour splash for +1 Glass (10–13px), +Bottle (12–16px), or calm settle for Undo.
   */
  triggerPour(kind = 'glass') {
    if (kind === 'bottle') {
      this.splashAt(0.78, 8.8, 3, 15);
      this.splashAt(0.84, 5.4, 3, 14);
      this.splashAt(0.71, -2.0, 2, 12);
      this.spawnBubbles(24, { centerX: 0.79, spreadX: 0.24, speedScale: 1.15 });
      return;
    }
    if (kind === 'undo') {
      this.splashAt(0.68, -2.2, 4, 8);
      this.splashAt(0.34, 1.1, 4, 8);
      return;
    }
    // +1 Glass crisp water pour near 78% width
    this.splashAt(0.78, 6.4, 3, 13);
    this.splashAt(0.73, -1.4, 2, 11);
    this.spawnBubbles(14, { centerX: 0.78, spreadX: 0.18, speedScale: 1.0 });
  }

  /**
   * Calm, classy interactive hover ripple capped tightly to ~4px–7px amplitude.
   */
  disturbPointer(normalizedX, pointerSpeedPxPerSec) {
    const speedNorm = clamp(Math.abs(pointerSpeedPxPerSec) / 950, 0, 1);
    if (speedNorm < 0.03) return;
    const direction = pointerSpeedPxPerSec >= 0 ? 1 : -1;
    const impulse = (0.45 + speedNorm * 1.95) * direction;
    this.splashAt(normalizedX, impulse, 2, 6.5);
  }

  /**
   * Returns current surface vertical displacement (px) at normalized x in [0, 1],
   * including subtle dual-frequency micro-ripples during active wave motion.
   */
  sampleSurfaceOffsetPx(normalizedX) {
    const n = this.columnCount;
    const exact = clamp(normalizedX, 0, 1) * (n - 1);
    const i0 = Math.floor(exact);
    const i1 = Math.min(n - 1, i0 + 1);
    const frac = exact - i0;
    const baseOffset = this.columns[i0].height * (1 - frac) + this.columns[i1].height * frac;

    // Subtle dual-frequency micro-ripple shimmer that scales smoothly with live motion
    const motionLevel = clamp(this.getWaveEnergy() / 48, 0.12, 1.0);
    const t = this.time;
    const microRipple =
      (Math.sin(normalizedX * Math.PI * 11 - t * 4.4) * 0.45 +
        Math.cos(normalizedX * Math.PI * 19 + t * 5.8) * 0.25) *
      motionLevel;

    return clamp(baseOffset + microRipple, -16, 16);
  }

  /**
   * Returns exact live wave surface Y coordinate in canvas CSS pixels at normalizedX.
   */
  getWaveY(normalizedX, canvasHeight = this.surfaceRefHeightPx) {
    const h = Math.max(40, canvasHeight);
    const visualFrac = mapFillPctToVisualHeightFrac(this.currentFillPct);
    const baseSurfaceY = h * (1 - visualFrac);
    return clamp(baseSurfaceY + this.sampleSurfaceOffsetPx(normalizedX), 6, h - 2);
  }

  /**
   * Returns total kinetic + potential wave energy (useful for testing & verification attributes).
   */
  getWaveEnergy() {
    let total = 0;
    for (let i = 0; i < this.columnCount; i += 1) {
      total += Math.abs(this.columns[i].height) + Math.abs(this.columns[i].velocity);
    }
    return total;
  }

  /**
   * Advances 72-column crisp water physics, fill interpolation, ambient swell, and hollow bubbles.
   */
  step(dtSec = 1 / 60) {
    const dt = clamp(Number(dtSec) || 1 / 60, 0.001, 0.05);
    const stepScale = dt * 60;
    this.time += dt;

    // 1. Smooth spring interpolation for base fill level with subtle natural settle
    const fillDiff = this.targetFillPct - this.currentFillPct;
    const fillAccel = fillDiff * 0.105;
    this.fillVelocity = (this.fillVelocity + fillAccel * stepScale) * Math.pow(0.76, stepScale);
    this.currentFillPct = clamp(this.currentFillPct + this.fillVelocity * stepScale, 0, 100);
    if (Math.abs(fillDiff) < 0.04 && Math.abs(this.fillVelocity) < 0.04) {
      this.currentFillPct = this.targetFillPct;
      this.fillVelocity = 0;
    }

    // 2. Calm resting ambient micro-swell (capped naturally around 1.5px–3px)
    const n = this.columnCount;
    const t = this.time;
    const ambientForce = this.currentFillPct < 2 ? 0.014 : 0.026;
    for (let i = 0; i < n; i += 1) {
      const col = this.columns[i];
      const u = i / (n - 1);
      const microSwell =
        (Math.sin(u * Math.PI * 3.4 - t * 1.65) * 0.58 +
          Math.cos(u * Math.PI * 6.2 + t * 2.25) * 0.42) *
        ambientForce;
      const force = -this.tension * col.height - this.damping * col.velocity + microSwell;
      col.velocity += force * stepScale;
      col.height += col.velocity * stepScale;
    }

    // 3. Neighbor wave propagation with soft reflective glass boundaries
    const spreadStep = this.spread * Math.min(1.2, stepScale);
    for (let pass = 0; pass < this.passes; pass += 1) {
      for (let i = 0; i < n; i += 1) {
        if (i > 0) {
          const d = spreadStep * (this.columns[i].height - this.columns[i - 1].height);
          this.leftDeltas[i] = d;
          this.columns[i - 1].velocity += d;
        }
        if (i < n - 1) {
          const d = spreadStep * (this.columns[i].height - this.columns[i + 1].height);
          this.rightDeltas[i] = d;
          this.columns[i + 1].velocity += d;
        }
      }

      for (let i = 0; i < n; i += 1) {
        if (i > 0) this.columns[i - 1].height += this.leftDeltas[i];
        if (i < n - 1) this.columns[i + 1].height += this.rightDeltas[i];
      }

      this.columns[0].height *= 0.99;
      this.columns[n - 1].height *= 0.99;
    }

    // Tight crisp water amplitude clamping (max 15.5px splash crest, calm decay)
    for (let i = 0; i < n; i += 1) {
      this.columns[i].height = clamp(this.columns[i].height, -15.5, 15.5);
      this.columns[i].velocity = clamp(this.columns[i].velocity, -18, 18);
    }

    // 4. Maintain serene hollow oxygen bubbles at 100% Daily Goal
    if (this.isGoalReached) {
      this.ambientBubbleCooldown -= dt;
      const ambientCount = this.bubbles.filter((b) => b.ambient).length;
      if (ambientCount < 11 && this.ambientBubbleCooldown <= 0) {
        this.spawnBubbles(1, { ambient: true, speedScale: 0.68 });
        this.ambientBubbleCooldown = 0.3 + Math.random() * 0.28;
      }
    }

    // 5. Advance rising hollow bubbles & strictly pop at live wave surface getWaveY(bubble.x)
    const refH = this.surfaceRefHeightPx;
    const survivingBubbles = [];
    for (let i = 0; i < this.bubbles.length; i += 1) {
      const b = this.bubbles[i];
      b.yNorm += b.riseSpeed * dt;
      b.wobblePhase += b.wobbleFreq * dt;
      const xDisplay = clamp(b.xNorm + Math.sin(b.wobblePhase) * b.wobbleAmp, 0.02, 0.98);
      const bubbleTopY = refH * (1 - b.yNorm) - b.radius;
      const liveSurfaceY = this.getWaveY(xDisplay, refH);

      if (bubbleTopY <= liveSurfaceY) {
        // Strictly pop right at the waterline with a 180ms expanding faint surface ring
        this.pops.push({
          xNorm: xDisplay,
          ageSec: 0,
          durationSec: BUBBLE_POP_DURATION_SEC,
          startRadius: b.radius * 0.85,
          maxRadius: b.radius * 2.35,
        });
      } else {
        survivingBubbles.push(b);
      }
    }
    this.bubbles = survivingBubbles;

    // 6. Advance 180ms surface pop rings
    const survivingPops = [];
    for (let i = 0; i < this.pops.length; i += 1) {
      const p = this.pops[i];
      p.ageSec += dt;
      if (p.ageSec < p.durationSec) {
        survivingPops.push(p);
      }
    }
    this.pops = survivingPops;
  }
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
 * Manages the live DPR-scaled HTML5 Canvas, ResizeObserver, rAF loop,
 * document.hidden pause, and smoky obsidian-glass aquatic rendering.
 */
export class WaterCanvasController {
  constructor() {
    this.sim = new WaterFluidSimulation();
    this.canvas = null;
    this.ctx = null;
    this.hostCard = null;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.rafId = null;
    this.lastFrameTime = 0;
    this.resizeObserver = null;
    this.visibilityHandler = null;
    this.isDark = true;
    this.paused = false;
  }

  attach(canvas, hostCard, { targetFillPct, isDark }) {
    this.detach();
    this.canvas = canvas;
    this.hostCard = hostCard;
    this.ctx = canvas.getContext('2d');
    this.isDark = Boolean(isDark);

    const isFirstAttach = !this.sim.hasInitialized;
    this.sim.setTargetFillPct(targetFillPct, { immediate: isFirstAttach });

    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }

    if (typeof document !== 'undefined') {
      this.paused = Boolean(document.hidden);
      this.visibilityHandler = () => {
        this.paused = Boolean(document.hidden);
        if (this.hostCard) {
          this.hostCard.setAttribute('data-paused', this.paused ? 'true' : 'false');
        }
        if (this.paused) {
          this.stopLoop();
        } else {
          this.startLoop();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    this.renderFrame();
    if (!this.paused) {
      this.startLoop();
    }
  }

  detach() {
    this.stopLoop();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.hostCard = null;
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.width === w && this.height === h && this.dpr === dpr) return;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.sim.setReferenceHeightPx(h);
  }

  startLoop() {
    if (this.rafId !== null || !this.canvas) return;
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      if (!this.canvas || this.paused) {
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
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!ctx || w <= 1 || h <= 1) return;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Visual height mapped cleanly to 5% (empty) .. 78% (100% goal) -> ~22% top headroom
    const visualFrac = mapFillPctToVisualHeightFrac(this.sim.currentFillPct);
    const baseSurfaceY = h * (1 - visualFrac);

    const cols = this.sim.columns;
    const n = cols.length;
    const stepX = w / (n - 1);
    const t = this.sim.time;
    const isDark = this.isDark;

    if (this.hostCard) {
      this.hostCard.setAttribute('data-wave-energy', this.sim.getWaveEnergy().toFixed(2));
      this.hostCard.setAttribute('data-active-bubbles', String(this.sim.bubbles.length));
      this.hostCard.setAttribute('data-visual-fill-pct', String(Math.round(visualFrac * 100)));
    }

    // =========================================================================
    // 1. Ultra-Subtle Background Parallax Wave (depth felt, never shouted)
    // =========================================================================
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < n; i += 1) {
      const x = i * stepX;
      const u = i / (n - 1);
      const laggedIdx = clamp(n - 1 - i, 0, n - 1);
      const parallaxSwell =
        Math.sin(u * Math.PI * 2.5 + t * 0.9 + 1.3) * 1.9 +
        Math.cos(u * Math.PI * 4.2 - t * 0.68) * 0.95 +
        cols[laggedIdx].height * 0.22;
      const y = clamp(baseSurfaceY - 2.2 + parallaxSwell, 4, h - 2);
      if (i === 0) {
        ctx.lineTo(x, y);
      } else {
        const prevX = (i - 1) * stepX;
        const midX = (prevX + x) * 0.5;
        ctx.quadraticCurveTo(prevX, y, midX, y);
      }
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = isDark ? 'rgba(14, 116, 144, 0.12)' : 'rgba(14, 165, 233, 0.07)';
    ctx.fill();

    // =========================================================================
    // 2. Primary 72-Column Spring-Physics Surface & Smoky Obsidian Water Fill
    // =========================================================================
    const pts = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const u = i / (n - 1);
      pts[i] = {
        x: i * stepX,
        y: this.sim.getWaveY(u, h),
      };
    }

    const traceFrontSurfacePath = (targetCtx) => {
      targetCtx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < n - 1; i += 1) {
        const xc = (pts[i].x + pts[i + 1].x) * 0.5;
        const yc = (pts[i].y + pts[i + 1].y) * 0.5;
        targetCtx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
      }
      targetCtx.lineTo(pts[n - 1].x, pts[n - 1].y);
    };

    ctx.beginPath();
    traceFrontSurfacePath(ctx);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();

    const bodyGrad = ctx.createLinearGradient(0, Math.max(0, baseSurfaceY - 6), 0, h);
    if (isDark) {
      // Smoky Obsidian Glass water palette (desaturated, deep, serene)
      bodyGrad.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
      bodyGrad.addColorStop(0.25, 'rgba(14, 116, 144, 0.24)');
      bodyGrad.addColorStop(1, 'rgba(6, 36, 52, 0.52)');
    } else {
      // Softly translucent sky-aqua in Light Mode
      bodyGrad.addColorStop(0, 'rgba(14, 165, 233, 0.12)');
      bodyGrad.addColorStop(1, 'rgba(56, 189, 248, 0.20)');
    }
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // =========================================================================
    // 3. Underwater Caustics + Hollow Glass Micro-Bubbles (strictly clipped below surface)
    // =========================================================================
    ctx.save();
    ctx.clip();

    // Ultra-soft drifting underwater caustic bands
    const causticBands = [
      { cx: 0.22 + Math.sin(t * 0.35) * 0.11, wFrac: 0.25, tilt: 0.28, alpha: isDark ? 0.048 : 0.14 },
      { cx: 0.54 + Math.cos(t * 0.29 + 1.1) * 0.13, wFrac: 0.22, tilt: 0.24, alpha: isDark ? 0.042 : 0.12 },
      { cx: 0.82 + Math.sin(t * 0.4 + 2.5) * 0.09, wFrac: 0.2, tilt: 0.3, alpha: isDark ? 0.045 : 0.13 },
    ];
    for (let i = 0; i < causticBands.length; i += 1) {
      const band = causticBands[i];
      const bx = band.cx * w;
      const bw = band.wFrac * w;
      const topY = Math.max(0, baseSurfaceY - 4);
      const grad = ctx.createLinearGradient(bx, topY, bx + bw * band.tilt, h);
      const colorRgb = isDark ? '125, 211, 252' : '255, 255, 255';
      grad.addColorStop(0, `rgba(${colorRgb}, ${band.alpha})`);
      grad.addColorStop(0.55, `rgba(${colorRgb}, ${band.alpha * 0.42})`);
      grad.addColorStop(1, `rgba(${colorRgb}, 0)`);

      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.45, topY);
      ctx.lineTo(bx + bw * 0.45, topY);
      ctx.lineTo(bx + bw * (0.45 + band.tilt), h);
      ctx.lineTo(bx - bw * (0.45 - band.tilt), h);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Hollow Glass Micro-Bubbles (thin translucent ring + faint interior + top-left glint dot)
    for (let i = 0; i < this.sim.bubbles.length; i += 1) {
      const b = this.sim.bubbles[i];
      const xDisplay = clamp(b.xNorm + Math.sin(b.wobblePhase) * b.wobbleAmp, 0.02, 0.98);
      const bx = xDisplay * w;
      const by = h * (1 - b.yNorm);
      const r = b.radius;
      const liveSurfaceY = this.sim.getWaveY(xDisplay, h);
      // Extra guard: never draw a bubble above the live wave surface
      if (by - r < liveSurfaceY) continue;

      // Faint translucent hollow interior
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = isDark
        ? `rgba(224, 242, 254, ${0.08 * b.alpha})`
        : `rgba(255, 255, 255, ${0.18 * b.alpha})`;
      ctx.fill();

      // Thin soft glass sphere ring stroke
      ctx.strokeStyle = isDark
        ? `rgba(186, 230, 253, ${0.38 * b.alpha})`
        : `rgba(14, 165, 233, ${0.36 * b.alpha})`;
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // Tiny off-center top-left white specular glint dot (0.35 * radius)
      const glintR = Math.max(0.45, r * 0.35);
      ctx.beginPath();
      ctx.arc(bx - r * 0.34, by - r * 0.34, glintR, 0, Math.PI * 2);
      ctx.fillStyle = isDark
        ? `rgba(255, 255, 255, ${0.72 * b.alpha})`
        : `rgba(255, 255, 255, ${0.88 * b.alpha})`;
      ctx.fill();
    }

    // Subtle smoked bottom & side vessel inner depth vignette inside the water
    if (isDark) {
      const sideVig = ctx.createLinearGradient(0, 0, w, 0);
      sideVig.addColorStop(0, 'rgba(3, 8, 14, 0.32)');
      sideVig.addColorStop(0.06, 'rgba(3, 8, 14, 0)');
      sideVig.addColorStop(0.94, 'rgba(3, 8, 14, 0)');
      sideVig.addColorStop(1, 'rgba(3, 8, 14, 0.32)');
      ctx.fillStyle = sideVig;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();

    // =========================================================================
    // 4. 180ms Expanding Faint Surface Ring Ripples Where Bubbles Pop
    // =========================================================================
    for (let i = 0; i < this.sim.pops.length; i += 1) {
      const p = this.sim.pops[i];
      const progress = clamp(p.ageSec / p.durationSec, 0, 1);
      const radius = p.startRadius + (p.maxRadius - p.startRadius) * progress;
      const alpha = (1 - progress) * (isDark ? 0.36 : 0.3);
      const px = p.xNorm * w;
      const py = this.sim.getWaveY(p.xNorm, h);
      ctx.beginPath();
      ctx.ellipse(px, py, radius * 1.25, radius * 0.42, 0, 0, Math.PI * 2);
      ctx.strokeStyle = isDark
        ? `rgba(186, 230, 253, ${alpha})`
        : `rgba(14, 165, 233, ${alpha})`;
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    // =========================================================================
    // 5. Razor-Thin 1px Realistic Meniscus Surface Highlight
    // =========================================================================
    ctx.save();
    const shimmerShift = Math.sin(t * 0.85) * 0.2 + 0.5;
    const rimGrad = ctx.createLinearGradient(0, 0, w, 0);
    if (isDark) {
      rimGrad.addColorStop(0, 'rgba(186, 230, 253, 0.30)');
      rimGrad.addColorStop(clamp(shimmerShift - 0.16, 0.05, 0.88), 'rgba(186, 230, 253, 0.48)');
      rimGrad.addColorStop(clamp(shimmerShift, 0.1, 0.92), 'rgba(224, 242, 254, 0.62)');
      rimGrad.addColorStop(clamp(shimmerShift + 0.16, 0.15, 0.96), 'rgba(186, 230, 253, 0.48)');
      rimGrad.addColorStop(1, 'rgba(186, 230, 253, 0.30)');
    } else {
      rimGrad.addColorStop(0, 'rgba(14, 165, 233, 0.32)');
      rimGrad.addColorStop(clamp(shimmerShift, 0.1, 0.92), 'rgba(56, 189, 248, 0.56)');
      rimGrad.addColorStop(1, 'rgba(14, 165, 233, 0.32)');
    }

    ctx.beginPath();
    traceFrontSurfacePath(ctx);
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1;
    ctx.shadowBlur = 4;
    ctx.shadowColor = isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(14, 165, 233, 0.22)';
    ctx.stroke();
    ctx.restore();

    // =========================================================================
    // 6. Delicate 0.6px White Specular Shimmer Strictly on Wave Peaks
    // =========================================================================
    ctx.save();
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.62)' : 'rgba(255, 255, 255, 0.78)';
    ctx.lineCap = 'round';
    for (let i = 1; i < n - 2; i += 1) {
      const isPeak =
        cols[i].height < -0.45 ||
        (pts[i].y < pts[i - 1].y && pts[i].y <= pts[i + 1].y);
      if (!isPeak) continue;
      ctx.beginPath();
      ctx.moveTo(pts[i].x, pts[i].y - 0.5);
      ctx.lineTo(pts[i + 1].x, pts[i + 1].y - 0.5);
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }
}
