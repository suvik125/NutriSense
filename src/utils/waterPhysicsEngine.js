// src/utils/waterPhysicsEngine.js
// Pure 1D shallow-water spring-column fluid simulation + rising micro-bubble physics
// + DPR-scaled HTML5 Canvas renderer for NutriSense's Obsidian Glass Daily Hydration card.

export const WATER_COLUMN_COUNT = 64;
export const WATER_SPRING_TENSION = 0.022;
export const WATER_SPRING_DAMPING = 0.032;
export const WATER_WAVE_SPREAD = 0.18;
export const WATER_PROPAGATION_PASSES = 5;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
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

  /**
   * Injects a smooth Gaussian-weighted vertical velocity impulse across neighboring columns.
   * normalizedX in [0, 1], strength > 0 pushes downward (like a pour), < 0 lifts upward.
   */
  splashAt(normalizedX, strength, radiusColumns = 3) {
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
        -26,
        26
      );
    }
  }

  /**
   * Spawns translucent rising micro-bubbles inside the water volume.
   */
  spawnBubbles(count, { centerX = 0.78, spreadX = 0.2, speedScale = 1, ambient = false } = {}) {
    const maxTotal = 56;
    const toAdd = Math.min(count, Math.max(0, maxTotal - this.bubbles.length));
    for (let i = 0; i < toAdd; i += 1) {
      const xNorm = ambient
        ? 0.05 + Math.random() * 0.9
        : clamp(centerX + (Math.random() - 0.5) * spreadX, 0.04, 0.96);
      const radius = ambient
        ? 1.2 + Math.random() * 1.8
        : 1.2 + Math.random() * 2.2; // 1.2px - 3.4px
      // yNorm: 0 is bottom of card, 1 is top of card
      const maxStartDepth = Math.max(0.06, (this.currentFillPct / 100) * 0.65);
      const yNorm = ambient
        ? 0.02 + Math.random() * 0.08
        : 0.04 + Math.random() * maxStartDepth;
      this.bubbles.push({
        xNorm,
        yNorm,
        radius,
        riseSpeed: (0.14 + Math.random() * 0.16) * speedScale, // normalized height/sec
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleFreq: 2.2 + Math.random() * 2.4,
        wobbleAmp: 0.003 + Math.random() * 0.006,
        opacity: ambient ? 0.34 + Math.random() * 0.32 : 0.45 + Math.random() * 0.38,
        ambient,
      });
    }
  }

  /**
   * Tactile pour splash for +1 Glass, +Bottle (500ml), or gentle calm settle for Undo.
   */
  triggerPour(kind = 'glass') {
    if (kind === 'bottle') {
      // Richer double-wave pour impulse near +Bottle / +1 Glass cluster
      this.splashAt(0.78, 9.6, 4);
      this.splashAt(0.84, 6.2, 3);
      this.splashAt(0.71, -2.4, 2);
      this.spawnBubbles(25, { centerX: 0.79, spreadX: 0.24, speedScale: 1.18 });
      return;
    }
    if (kind === 'undo') {
      // Gentle calm settle ripple across the center-right
      this.splashAt(0.68, -2.6, 5);
      this.splashAt(0.32, 1.4, 4);
      return;
    }
    // Default: +1 Glass pour at ~78% width sending a real wave rolling left
    this.splashAt(0.78, 7.2, 3);
    this.splashAt(0.73, -1.6, 2);
    this.spawnBubbles(14, { centerX: 0.78, spreadX: 0.18, speedScale: 1.0 });
  }

  /**
   * Delicate interactive hover ripple proportional to horizontal pointer speed.
   */
  disturbPointer(normalizedX, pointerSpeedPxPerSec) {
    const speedNorm = clamp(Math.abs(pointerSpeedPxPerSec) / 900, 0, 1);
    if (speedNorm < 0.03) return;
    const direction = pointerSpeedPxPerSec >= 0 ? 1 : -1;
    const impulse = (0.55 + speedNorm * 2.15) * direction;
    this.splashAt(normalizedX, impulse, 2);
  }

  /**
   * Returns current surface height offset (px) at normalized x in [0, 1].
   */
  sampleSurfaceOffsetPx(normalizedX) {
    const n = this.columnCount;
    const exact = clamp(normalizedX, 0, 1) * (n - 1);
    const i0 = Math.floor(exact);
    const i1 = Math.min(n - 1, i0 + 1);
    const t = exact - i0;
    return this.columns[i0].height * (1 - t) + this.columns[i1].height * t;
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
   * Advances spring-column wave physics, fill-level spring, ambient swell, and bubbles.
   * dtSec is clamped to avoid instability on slow frames or tab switches.
   */
  step(dtSec = 1 / 60) {
    const dt = clamp(Number(dtSec) || 1 / 60, 0.001, 0.05);
    const stepScale = dt * 60; // normalized to 60fps reference constants
    this.time += dt;

    // 1. Smooth spring interpolation for base fill level (weighty rise/lower with gentle settle)
    const fillDiff = this.targetFillPct - this.currentFillPct;
    const fillAccel = fillDiff * 0.095;
    this.fillVelocity = (this.fillVelocity + fillAccel * stepScale) * Math.pow(0.78, stepScale);
    this.currentFillPct = clamp(this.currentFillPct + this.fillVelocity * stepScale, -2, 104);
    if (Math.abs(fillDiff) < 0.04 && Math.abs(this.fillVelocity) < 0.04) {
      this.currentFillPct = this.targetFillPct;
      this.fillVelocity = 0;
    }

    // 2. Gentle continuous organic ambient micro-swell (water breathes calmly at rest)
    const n = this.columnCount;
    const t = this.time;
    const ambientAmp = this.currentFillPct < 2 ? 0.014 : 0.028;
    for (let i = 0; i < n; i += 1) {
      const col = this.columns[i];
      const u = i / (n - 1);
      const microSwell =
        (Math.sin(u * Math.PI * 3.2 - t * 1.45) * 0.6 +
          Math.cos(u * Math.PI * 5.4 + t * 1.95) * 0.4) *
        ambientAmp;
      const force = -this.tension * col.height - this.damping * col.velocity + microSwell;
      col.velocity += force * stepScale;
      col.height += col.velocity * stepScale;
    }

    // 3. Neighbor wave propagation with soft glass-wall reflections (4–6 passes per frame)
    const spreadStep = this.spread * Math.min(1.25, stepScale);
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

      // Soft reflective glass boundaries at left & right walls
      this.columns[0].height *= 0.992;
      this.columns[n - 1].height *= 0.992;
    }

    // Clamp extreme displacements so water never visually breaks out of the card
    for (let i = 0; i < n; i += 1) {
      this.columns[i].height = clamp(this.columns[i].height, -18, 18);
      this.columns[i].velocity = clamp(this.columns[i].velocity, -26, 26);
    }

    // 4. Maintain serene continuous oxygen micro-bubbles at 100% Daily Goal
    if (this.isGoalReached) {
      this.ambientBubbleCooldown -= dt;
      const ambientCount = this.bubbles.filter((b) => b.ambient).length;
      if (ambientCount < 12 && this.ambientBubbleCooldown <= 0) {
        this.spawnBubbles(1, { ambient: true, speedScale: 0.72 });
        this.ambientBubbleCooldown = 0.28 + Math.random() * 0.26;
      }
    }

    // 5. Advance rising bubbles & pop softly as they reach the moving water surface
    const surfaceNormBase = Math.max(0.06, clamp(this.currentFillPct, 0, 100) / 100);
    const survivingBubbles = [];
    for (let i = 0; i < this.bubbles.length; i += 1) {
      const b = this.bubbles[i];
      b.yNorm += b.riseSpeed * dt;
      b.wobblePhase += b.wobbleFreq * dt;
      const xDisplay = clamp(b.xNorm + Math.sin(b.wobblePhase) * b.wobbleAmp, 0.02, 0.98);
      // Convert column surface offset (roughly in px on a ~120px tall card) to normalized surface height
      const localSurfaceNorm = surfaceNormBase - this.sampleSurfaceOffsetPx(xDisplay) / 120;
      if (b.yNorm >= Math.min(0.97, localSurfaceNorm)) {
        // Pop softly at the surface
        this.pops.push({
          xNorm: xDisplay,
          yNorm: Math.min(0.97, localSurfaceNorm),
          radius: b.radius * 0.9,
          maxRadius: b.radius * 2.4,
          alpha: 0.55,
        });
      } else {
        survivingBubbles.push(b);
      }
    }
    this.bubbles = survivingBubbles;

    // 6. Advance surface bubble pop rings
    const survivingPops = [];
    for (let i = 0; i < this.pops.length; i += 1) {
      const p = this.pops[i];
      p.radius += dt * 11;
      p.alpha -= dt * 2.6;
      if (p.alpha > 0.02 && p.radius <= p.maxRadius) {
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
 * document.hidden pause, and obsidian-glass aquatic rendering.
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

    const fillPct = clamp(this.sim.currentFillPct, 0, 102);
    // Keep a delicate 7px glistening waterline at 0% and a crisp 6px meniscus headroom at 100%
    const minWaterPx = 7;
    const maxWaterPx = Math.max(minWaterPx + 10, h - 6);
    const waterHeightPx =
      fillPct <= 0.1
        ? minWaterPx
        : minWaterPx + (clamp(fillPct, 0, 100) / 100) * (maxWaterPx - minWaterPx);
    const baseSurfaceY = h - waterHeightPx;

    const cols = this.sim.columns;
    const n = cols.length;
    const stepX = w / (n - 1);
    const t = this.sim.time;
    const isDark = this.isDark;

    // Expose live telemetry attributes for automated verification without visible debug UI
    if (this.hostCard) {
      this.hostCard.setAttribute('data-wave-energy', this.sim.getWaveEnergy().toFixed(2));
      this.hostCard.setAttribute('data-active-bubbles', String(this.sim.bubbles.length));
    }

    // =========================================================================
    // 1. Background Depth Wave (3D Liquid Parallax behind primary spring wave)
    // =========================================================================
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < n; i += 1) {
      const x = i * stepX;
      const u = i / (n - 1);
      // Offset phase parallax wave softly coupled to mirrored/lagged column heights
      const laggedIdx = clamp(n - 1 - i, 0, n - 1);
      const parallaxSwell =
        Math.sin(u * Math.PI * 2.4 + t * 0.95 + 1.4) * 2.8 +
        Math.cos(u * Math.PI * 4.1 - t * 0.72) * 1.4 +
        cols[laggedIdx].height * 0.28;
      const y = clamp(baseSurfaceY - 3.5 + parallaxSwell, 2, h - 2);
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
    ctx.fillStyle = isDark ? 'rgba(14, 165, 233, 0.14)' : 'rgba(14, 165, 233, 0.09)';
    ctx.fill();

    // =========================================================================
    // 2. Primary Spring-Physics Front Water Surface & Obsidian Aquatic Gradient
    // =========================================================================
    const pts = new Array(n);
    for (let i = 0; i < n; i += 1) {
      pts[i] = {
        x: i * stepX,
        y: clamp(baseSurfaceY + cols[i].height, 2, h - 2),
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

    const bodyGrad = ctx.createLinearGradient(0, Math.max(0, baseSurfaceY - 8), 0, h);
    if (isDark) {
      // Obsidian Glass Aquarium multi-stop translucent aquatic gradient
      bodyGrad.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
      bodyGrad.addColorStop(0.42, 'rgba(14, 116, 144, 0.28)');
      bodyGrad.addColorStop(1, 'rgba(8, 47, 73, 0.42)');
    } else {
      // Airy translucent sky-aqua in Light Mode
      bodyGrad.addColorStop(0, 'rgba(14, 165, 233, 0.16)');
      bodyGrad.addColorStop(0.55, 'rgba(28, 177, 240, 0.20)');
      bodyGrad.addColorStop(1, 'rgba(56, 189, 248, 0.24)');
    }
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // =========================================================================
    // 3. Underwater Caustics + Rising Micro-Bubbles (masked strictly below surface)
    // =========================================================================
    ctx.save();
    ctx.clip();

    // Subtle slowly drifting caustic light bands underneath the surface
    const causticBands = [
      { cx: 0.22 + Math.sin(t * 0.38) * 0.12, wFrac: 0.26, tilt: 0.28, alpha: isDark ? 0.065 : 0.16 },
      { cx: 0.54 + Math.cos(t * 0.31 + 1.1) * 0.14, wFrac: 0.22, tilt: 0.24, alpha: isDark ? 0.055 : 0.14 },
      { cx: 0.82 + Math.sin(t * 0.44 + 2.5) * 0.1, wFrac: 0.2, tilt: 0.3, alpha: isDark ? 0.06 : 0.15 },
    ];
    for (let i = 0; i < causticBands.length; i += 1) {
      const band = causticBands[i];
      const bx = band.cx * w;
      const bw = band.wFrac * w;
      const topY = Math.max(0, baseSurfaceY - 4);
      const grad = ctx.createLinearGradient(bx, topY, bx + bw * band.tilt, h);
      const colorRgb = isDark ? '125, 211, 252' : '255, 255, 255';
      grad.addColorStop(0, `rgba(${colorRgb}, ${band.alpha})`);
      grad.addColorStop(0.55, `rgba(${colorRgb}, ${band.alpha * 0.45})`);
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

    // Translucent rising micro-bubbles with white specular rim highlight
    for (let i = 0; i < this.sim.bubbles.length; i += 1) {
      const b = this.sim.bubbles[i];
      const bx = clamp(b.xNorm + Math.sin(b.wobblePhase) * b.wobbleAmp, 0.02, 0.98) * w;
      const by = h - b.yNorm * h;
      const r = b.radius;

      // Soft translucent body
      const bGrad = ctx.createRadialGradient(bx - r * 0.32, by - r * 0.32, r * 0.1, bx, by, r);
      bGrad.addColorStop(0, `rgba(255, 255, 255, ${b.opacity * 0.92})`);
      bGrad.addColorStop(0.55, `rgba(186, 230, 253, ${b.opacity * 0.38})`);
      bGrad.addColorStop(1, `rgba(56, 189, 248, ${b.opacity * 0.08})`);

      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = bGrad;
      ctx.fill();

      // Delicate white rim highlight
      ctx.strokeStyle = isDark
        ? `rgba(224, 242, 254, ${b.opacity * 0.72})`
        : `rgba(14, 165, 233, ${b.opacity * 0.42})`;
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // Tiny crisp specular dot on top-left of bubble
      ctx.beginPath();
      ctx.arc(bx - r * 0.32, by - r * 0.32, Math.max(0.45, r * 0.24), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.95, b.opacity * 1.15)})`;
      ctx.fill();
    }

    ctx.restore();

    // =========================================================================
    // 4. Surface Bubble Pop Rings (soft dissipation right on the waterline)
    // =========================================================================
    for (let i = 0; i < this.sim.pops.length; i += 1) {
      const p = this.sim.pops[i];
      const px = p.xNorm * w;
      const py = clamp(baseSurfaceY + this.sim.sampleSurfaceOffsetPx(p.xNorm), 3, h - 3);
      ctx.beginPath();
      ctx.ellipse(px, py, p.radius * 1.2, p.radius * 0.45, 0, 0, Math.PI * 2);
      ctx.strokeStyle = isDark
        ? `rgba(224, 242, 254, ${p.alpha})`
        : `rgba(14, 165, 233, ${p.alpha * 0.75})`;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // =========================================================================
    // 5. Specular Meniscus Surface Rim (Key to Liquid Glass Realism)
    // =========================================================================
    ctx.save();
    const shimmerShift = (Math.sin(t * 0.85) * 0.2 + 0.5);
    const rimGrad = ctx.createLinearGradient(0, 0, w, 0);
    if (isDark) {
      rimGrad.addColorStop(0, 'rgba(125, 211, 252, 0.52)');
      rimGrad.addColorStop(clamp(shimmerShift - 0.18, 0.05, 0.9), 'rgba(186, 230, 253, 0.72)');
      rimGrad.addColorStop(clamp(shimmerShift, 0.1, 0.95), 'rgba(224, 242, 254, 0.88)');
      rimGrad.addColorStop(clamp(shimmerShift + 0.18, 0.15, 0.98), 'rgba(186, 230, 253, 0.72)');
      rimGrad.addColorStop(1, 'rgba(125, 211, 252, 0.52)');
    } else {
      rimGrad.addColorStop(0, 'rgba(14, 165, 233, 0.44)');
      rimGrad.addColorStop(clamp(shimmerShift, 0.1, 0.95), 'rgba(56, 189, 248, 0.78)');
      rimGrad.addColorStop(1, 'rgba(14, 165, 233, 0.44)');
    }

    ctx.beginPath();
    traceFrontSurfacePath(ctx);
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1.5;
    ctx.shadowBlur = 8;
    ctx.shadowColor = isDark ? 'rgba(56, 189, 248, 0.55)' : 'rgba(14, 165, 233, 0.35)';
    ctx.stroke();
    ctx.restore();

    // =========================================================================
    // 6. Delicate 0.8px Crisp White Glint Line at Moving Wave Peaks
    // =========================================================================
    ctx.save();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.88)';
    ctx.lineCap = 'round';
    for (let i = 1; i < n - 2; i += 1) {
      // Detect upward wave crest segments (height negative = higher on screen, or convex peak)
      const isPeak =
        cols[i].height < -0.35 ||
        (pts[i].y <= pts[i - 1].y && pts[i].y <= pts[i + 1].y);
      if (!isPeak) continue;
      ctx.beginPath();
      ctx.moveTo(pts[i].x, pts[i].y - 0.6);
      ctx.lineTo(pts[i + 1].x, pts[i + 1].y - 0.6);
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }
}
