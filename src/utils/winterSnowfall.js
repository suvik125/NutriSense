// src/utils/winterSnowfall.js
// Pure winter snowfall physics + lightweight 60fps requestAnimationFrame canvas controller
// shared by the NutriSense AI Copilot composer and Meal Plan Smart Recipe Finder.
// Supports 3 depth layers (distant micro-snow, midground crisp dots, hero 6-pointed frost crystals),
// gentle horizontal wind sway, landing frost shimmer, prefers-reduced-motion, visibilitychange
// tab-hide auto-pause, and strict 0% CPU/GPU cleanup.

export const WINTER_SNOW_DEFAULT_COUNT = 42;
export const WINTER_SNOW_FINDER_COUNT = 54;
export const WINTER_SNOW_CANVAS_HEIGHT = 130;

/**
 * Creates a deterministic, balanced distribution of 35–60 snowflakes across 3 visual layers:
 * - Layer 1 (55%): Distant micro-snow (0.8–1.6px radius, opacity 0.25–0.55, slow drift)
 * - Layer 2 (35%): Midground crisp snowflakes (1.8–2.8px radius, #FFFFFF / #E0F2FE, medium fall)
 * - Layer 3 (10%): Hero twinkling 6-pointed frost crystals (4–6.5px size, slow rotation & twinkle)
 */
export function createWinterSnowflakes(
  count = WINTER_SNOW_DEFAULT_COUNT,
  width = 640,
  height = WINTER_SNOW_CANVAS_HEIGHT,
  options = {}
) {
  const safeCount = Math.max(35, Math.min(60, Math.round(Number(count) || WINTER_SNOW_DEFAULT_COUNT)));
  const safeWidth = Math.max(120, Number(width) || 640);
  const safeHeight = Math.max(60, Number(height) || WINTER_SNOW_CANVAS_HEIGHT);
  const maxCrystalRadius = Math.max(5.5, Math.min(6.5, Number(options.maxCrystalRadius) || 6.0));

  const layer1Count = Math.round(safeCount * 0.55);
  const layer3Count = Math.max(3, Math.round(safeCount * 0.1));
  const layer2Count = Math.max(1, safeCount - layer1Count - layer3Count);

  const flakes = [];

  for (let i = 0; i < safeCount; i += 1) {
    // Low-discrepancy quasi-random factors for natural organic spacing without clumping
    const fA = ((i + 0.5) * 0.61803398875) % 1;
    const fB = ((i + 1.3) * 0.75487766625 + 0.13) % 1;
    const fC = ((i + 2.7) * 0.56984029099 + 0.29) % 1;
    const fD = ((i + 4.1) * 0.38196601125 + 0.41) % 1;

    let layer = 1;
    if (i >= layer1Count && i < layer1Count + layer2Count) {
      layer = 2;
    } else if (i >= layer1Count + layer2Count) {
      layer = 3;
    }

    const padX = 18;
    const usableW = Math.max(40, safeWidth - padX * 2);
    const baseX = padX + (((i + 0.5) / safeCount + (fA - 0.5) * 0.14 + 1) % 1) * usableW;
    const y = fB * (safeHeight - 6);

    if (layer === 1) {
      flakes.push({
        id: i,
        layer: 1,
        baseX,
        x: baseX,
        y,
        radius: Number((0.8 + fC * 0.8).toFixed(2)), // 0.8px – 1.6px
        baseOpacity: Number((0.25 + fD * 0.3).toFixed(2)), // 0.25 – 0.55
        vy: Number((12 + fC * 10).toFixed(2)), // slow gentle downward drift (px/s)
        swayAmp: Number((5 + fA * 8).toFixed(2)),
        swaySpeed: Number((0.45 + fD * 0.55).toFixed(2)),
        swayPhase: Number((fB * Math.PI * 2).toFixed(3)),
        rotation: 0,
        rotSpeed: 0,
        twinklePhase: 0,
        twinkleSpeed: 0,
        color: '#FFFFFF',
      });
    } else if (layer === 2) {
      flakes.push({
        id: i,
        layer: 2,
        baseX,
        x: baseX,
        y,
        radius: Number((1.8 + fC * 1.0).toFixed(2)), // 1.8px – 2.8px
        baseOpacity: Number((0.55 + fD * 0.32).toFixed(2)), // 0.55 – 0.87
        vy: Number((22 + fC * 14).toFixed(2)), // medium gentle fall (px/s)
        swayAmp: Number((8 + fA * 11).toFixed(2)),
        swaySpeed: Number((0.65 + fD * 0.6).toFixed(2)),
        swayPhase: Number((fB * Math.PI * 2).toFixed(3)),
        rotation: 0,
        rotSpeed: 0,
        twinklePhase: 0,
        twinkleSpeed: 0,
        color: i % 2 === 0 ? '#FFFFFF' : '#E0F2FE',
      });
    } else {
      const crystalSpan = maxCrystalRadius - 4.0;
      flakes.push({
        id: i,
        layer: 3,
        baseX,
        x: baseX,
        y,
        radius: Number((4.0 + fC * crystalSpan).toFixed(2)), // 4px – 6.5px 6-pointed frost crystal
        baseOpacity: Number((0.68 + fD * 0.27).toFixed(2)), // 0.68 – 0.95
        vy: Number((16 + fC * 10).toFixed(2)), // graceful floating descent (px/s)
        swayAmp: Number((10 + fA * 12).toFixed(2)),
        swaySpeed: Number((0.55 + fD * 0.5).toFixed(2)),
        swayPhase: Number((fB * Math.PI * 2).toFixed(3)),
        rotation: Number((fA * Math.PI * 2).toFixed(3)),
        rotSpeed: Number(((fD - 0.5) * 1.2).toFixed(3)),
        twinklePhase: Number((fC * Math.PI * 2).toFixed(3)),
        twinkleSpeed: Number((1.8 + fB * 1.5).toFixed(2)),
        color: '#F0F9FF',
      });
    }
  }

  return flakes;
}

/**
 * Computes natural opacity for a flake:
 * - Smooth fade-in near the top edge of the snowfall zone
 * - Smooth landing fade-out right as it settles onto the snow cap
 * - Subtle twinkle modulation for Layer 3 hero crystals
 */
export function computeSnowflakeAlpha(flake, height = WINTER_SNOW_CANVAS_HEIGHT, elapsedSec = 0) {
  const safeHeight = Math.max(40, Number(height) || WINTER_SNOW_CANVAS_HEIGHT);
  const fadeInZone = Math.min(24, safeHeight * 0.22);
  const fadeOutZone = Math.min(22, safeHeight * 0.2);

  let alpha = Number(flake.baseOpacity) || 0.5;

  if (flake.y < fadeInZone) {
    const t = Math.max(0, Math.min(1, flake.y / fadeInZone));
    alpha *= t * t * (3 - 2 * t);
  }

  const distFromLanding = safeHeight - 2 - flake.y;
  if (distFromLanding < fadeOutZone) {
    const t = Math.max(0, Math.min(1, distFromLanding / fadeOutZone));
    alpha *= t * t * (3 - 2 * t);
  }

  if (flake.layer === 3 && flake.twinkleSpeed > 0) {
    const twinkle = 0.78 + 0.22 * Math.sin(elapsedSec * flake.twinkleSpeed + flake.twinklePhase);
    alpha *= twinkle;
  }

  return Math.max(0, Math.min(1, alpha));
}

/**
 * Advances a single snowflake strictly DOWNWARD by dtSec with gentle sinusoidal wind sway.
 * Returns { landed: boolean, landX: number } when the flake settles onto the snow cap.
 */
export function stepWinterSnowflake(flake, dtSec, width, height, elapsedSec = 0) {
  const safeDt = Math.max(0, Math.min(0.08, Number(dtSec) || 0));
  const safeWidth = Math.max(120, Number(width) || 640);
  const safeHeight = Math.max(60, Number(height) || WINTER_SNOW_CANVAS_HEIGHT);

  const prevY = flake.y;
  flake.y += flake.vy * safeDt;
  flake.x =
    flake.baseX + Math.sin(elapsedSec * flake.swaySpeed + flake.swayPhase) * flake.swayAmp;

  // Keep x gently wrapped inside the snowfall bounds
  if (flake.x < 6) flake.x = 6;
  if (flake.x > safeWidth - 6) flake.x = safeWidth - 6;

  if (flake.layer === 3) {
    flake.rotation += flake.rotSpeed * safeDt;
  }

  const landingThreshold = safeHeight - 7;
  const landed = prevY < landingThreshold && flake.y >= landingThreshold;
  const landX = flake.x;

  if (flake.y > safeHeight + 3) {
    // Respawn smoothly at top with gentle horizontal shift
    flake.y = -3 - flake.radius;
    const padX = 18;
    const usableW = Math.max(40, safeWidth - padX * 2);
    const shift = (((flake.id + 1) * 0.61803398875 + elapsedSec * 0.09) % 1) * usableW;
    flake.baseX = padX + shift;
    flake.x = flake.baseX;
  }

  return { landed, landX };
}

function drawSixPointedCrystal(ctx, x, y, size, rotation, alpha, isDark) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = isDark ? '#F0F9FF' : '#0284C7';
  ctx.lineWidth = Math.max(0.85, size * 0.17);
  ctx.lineCap = 'round';
  ctx.shadowColor = isDark ? 'rgba(186, 230, 253, 0.85)' : 'rgba(56, 189, 248, 0.45)';
  ctx.shadowBlur = isDark ? 6 : 4;

  const arm = size;
  const branchOrigin = arm * 0.56;
  const branchLen = arm * 0.34;

  for (let i = 0; i < 6; i += 1) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -arm);
    // Delicate frost chevron branches
    ctx.moveTo(0, -branchOrigin);
    ctx.lineTo(-branchLen * 0.65, -(branchOrigin + branchLen * 0.65));
    ctx.moveTo(0, -branchOrigin);
    ctx.lineTo(branchLen * 0.65, -(branchOrigin + branchLen * 0.65));
    ctx.stroke();
  }

  // Tiny bright icy center dot
  ctx.beginPath();
  ctx.fillStyle = isDark ? '#FFFFFF' : '#E0F2FE';
  ctx.arc(0, 0, Math.max(0.7, size * 0.16), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Lightweight, self-cleaning 60fps canvas animation controller for snowfall overlays.
 * Automatically pauses when the browser tab is hidden (document.hidden) and cancels
 * requestAnimationFrame + disconnects ResizeObserver cleanly on stop() for 0% CPU/GPU waste.
 */
export class WinterSnowfallController {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.rafId = null;
    this.resizeObserver = null;
    this.visibilityHandler = null;
    this.flakes = [];
    this.shimmers = [];
    this.width = 0;
    this.height = WINTER_SNOW_CANVAS_HEIGHT;
    this.lastTime = 0;
    this.elapsedSec = 0;
    this.running = false;
    this.shimmerRadius = 1.2;
    this.maxShimmers = 10;
    this.tickFn = null;
  }

  isRunning() {
    return this.running;
  }

  start(canvas, options = {}) {
    if (!canvas || typeof window === 'undefined') return;
    if (this.canvas === canvas && this.running) return;

    this.stop();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (!this.ctx) return;

    const flakeCount = Number(options.count) || WINTER_SNOW_DEFAULT_COUNT;
    const maxCrystalRadius = Number(options.maxCrystalRadius) || 6.0;
    this.shimmerRadius = Number(options.shimmerRadius) || 1.25;
    this.maxShimmers = Number(options.maxShimmers) || 12;
    this.onFlakeLanded = typeof options.onFlakeLanded === 'function' ? options.onFlakeLanded : null;
    const ignoreReducedMotion = Boolean(options.ignoreReducedMotion);

    this._syncDimensions();
    this.flakes = createWinterSnowflakes(flakeCount, this.width, this.height, {
      maxCrystalRadius,
    });
    this.shimmers = [];
    this.elapsedSec = 0;
    this.lastTime = performance.now();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this._syncDimensions();
      });
      this.resizeObserver.observe(canvas);
    }

    const prefersReducedMotion =
      !ignoreReducedMotion &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      // Respect reduced motion: render one calm static snowfall frame without a continuous rAF loop
      this.running = false;
      this._renderFrame(0);
      return;
    }

    this.running = true;
    const tick = (now) => {
      if (!this.running || !this.canvas || !this.canvas.isConnected) {
        this.stop();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        this.rafId = null;
        return;
      }
      const dtSec = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.elapsedSec += dtSec;

      this._renderFrame(dtSec);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.tickFn = tick;

    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (!this.running || !this.canvas || !this.canvas.isConnected) return;
        if (document.hidden) {
          if (this.rafId !== null) {
            window.cancelAnimationFrame(this.rafId);
            this.rafId = null;
          }
        } else if (this.rafId === null && this.tickFn) {
          this.lastTime = performance.now();
          this.rafId = window.requestAnimationFrame(this.tickFn);
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    if (typeof document === 'undefined' || !document.hidden) {
      this.rafId = window.requestAnimationFrame(tick);
    }
  }

  _syncDimensions() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(120, Math.round(rect.width || this.canvas.offsetWidth || 600));
    const cssH = Math.max(60, Math.round(rect.height || WINTER_SNOW_CANVAS_HEIGHT));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (cssW !== this.width || cssH !== this.height) {
      const prevW = this.width || cssW;
      const prevH = this.height || cssH;
      this.width = cssW;
      this.height = cssH;
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Rescale existing flake coordinates smoothly across the updated bounds
      if (this.flakes.length > 0 && prevW > 0 && prevH > 0) {
        const scaleX = cssW / prevW;
        const scaleY = cssH / prevH;
        for (let i = 0; i < this.flakes.length; i += 1) {
          this.flakes[i].baseX = Math.max(12, Math.min(cssW - 12, this.flakes[i].baseX * scaleX));
          this.flakes[i].y = Math.max(-4, Math.min(cssH, this.flakes[i].y * scaleY));
        }
      }
    }
  }

  _renderFrame(dtSec) {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const isDark = document.documentElement.classList.contains('dark');

    ctx.clearRect(0, 0, this.width, this.height);

    // Step & draw snowflakes (Layer 1 -> Layer 2 -> Layer 3)
    for (let i = 0; i < this.flakes.length; i += 1) {
      const flake = this.flakes[i];
      if (dtSec > 0) {
        const res = stepWinterSnowflake(flake, dtSec, this.width, this.height, this.elapsedSec);
        if (res.landed) {
          if (this.onFlakeLanded) {
            this.onFlakeLanded(res.landX);
          }
          if (this.shimmers.length < this.maxShimmers) {
            this.shimmers.push({
              x: res.landX,
              y: this.height - 4.5,
              age: 0,
              maxAge: 0.65,
            });
          }
        }
      }

      const alpha = computeSnowflakeAlpha(flake, this.height, this.elapsedSec);
      if (alpha <= 0.01) continue;

      if (flake.layer === 3) {
        drawSixPointedCrystal(
          ctx,
          flake.x,
          flake.y,
          flake.radius,
          flake.rotation,
          isDark ? alpha : alpha * 0.72,
          isDark
        );
      } else {
        ctx.save();
        ctx.beginPath();
        if (isDark) {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = flake.color;
          if (flake.layer === 2) {
            ctx.shadowColor = 'rgba(224, 242, 254, 0.72)';
            ctx.shadowBlur = 5;
          }
        } else {
          // Crisp cool icy tint in Light Mode so snowflakes read delicately on bright surfaces
          ctx.globalAlpha = flake.layer === 1 ? alpha * 0.68 : alpha * 0.8;
          ctx.fillStyle = flake.layer === 1 ? '#7DD3FC' : '#38BDF8';
          ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
          ctx.shadowBlur = 3;
        }
        ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Draw subtle 1–2px icy sparkle glints where flakes settle onto the snow cap
    for (let i = this.shimmers.length - 1; i >= 0; i -= 1) {
      const s = this.shimmers[i];
      s.age += dtSec;
      if (s.age >= s.maxAge) {
        this.shimmers.splice(i, 1);
        continue;
      }
      const life = Math.sin((s.age / s.maxAge) * Math.PI);
      ctx.save();
      ctx.globalAlpha = life * (isDark ? 0.72 : 0.5);
      ctx.fillStyle = isDark ? '#FFFFFF' : '#7DD3FC';
      ctx.shadowColor = isDark ? 'rgba(224, 242, 254, 0.92)' : 'rgba(56, 189, 248, 0.52)';
      ctx.shadowBlur = 5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, this.shimmerRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  stop() {
    this.running = false;
    this.tickFn = null;
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.resizeObserver) {
      try {
        this.resizeObserver.disconnect();
      } catch {
        // Ignore observer disconnect errors
      }
      this.resizeObserver = null;
    }
    if (this.ctx && this.canvas) {
      try {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      } catch {
        // Ignore clear errors
      }
    }
    this.canvas = null;
    this.ctx = null;
    this.onFlakeLanded = null;
    this.flakes = [];
    this.shimmers = [];
    this.width = 0;
  }
}
