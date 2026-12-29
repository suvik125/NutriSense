// src/utils/snowmanGame.js
// Pure physics + interactive 60fps canvas controller for the NutriSense AI Copilot
// "Roll · Stack · Throw" Snowman Mini-Game layered seamlessly over the winter snowfall
// and dynamic composer snow cap.
//
// Zero external dependencies. Runs smoothly when isWinterMode === true (never frozen by
// prefers-reduced-motion since the user controls winter mode via the single ❄️ button),
// auto-pauses on document.hidden, and performs 0% CPU/GPU cleanup on stop().

import {
  WINTER_SNOW_DEFAULT_COUNT,
  computeSnowflakeAlpha,
  createWinterSnowflakes,
  stepWinterSnowflake,
} from './winterSnowfall.js';

export const SNOWMAN_CANVAS_HEIGHT = 148;
export const SNOWMAN_LEDGE_OFFSET_BOTTOM = 16; // Distance from canvas bottom to composer pill top edge
export const SNOWMAN_LEDGE_INSET_X = 28; // Horizontal inset from canvas edges (20px outer pad + 8px shoulder taper)
export const SNOWMAN_MAX_COUNT = 5;
export const SNOWMAN_BALL_MIN_R = 5.5;
export const SNOWMAN_BALL_MAX_R = 15.0;
export const SNOWMAN_GRAVITY = 520;
export const SNOWMAN_PILE_BINS = 72;

/**
 * Computes responsive maximum snowman count for wide search bars (like Smart Recipe Finder):
 * up to 7 on wide desktop, 6 on medium desktop, 4 on compact tablets/phones, 3 on narrow mobile.
 */
export function computeResponsiveMaxSnowmen(width) {
  const w = Math.max(0, Number(width) || 0);
  if (w >= 820) return 7;
  if (w >= 600) return 6;
  if (w >= 380) return 4;
  return 3;
}

export const SNOWMAN_HINTS = {
  INITIAL: 'Drag on the snow to build a snowman',
  BUILT: 'Snowman built! Add a third ball for a scarf.',
  SCARF: 'Scarf unlocked! Hold your snowman to throw.',
  DIRECT_HIT: 'Direct hit!',
  KNOCKOUT: 'Knockout!',
};

/**
 * Generates an organic multi-mound initial snow heightmap (in px above the pill rim)
 * tapering smoothly to 0 at both curved shoulders so the composer snow cap looks cozy
 * immediately on load.
 */
export function createInitialSnowPile(bins = SNOWMAN_PILE_BINS) {
  const safeBins = Math.max(24, Math.round(Number(bins) || SNOWMAN_PILE_BINS));
  const pile = new Float32Array(safeBins);
  for (let i = 0; i < safeBins; i += 1) {
    const t = i / (safeBins - 1);
    // Smooth shoulder envelope: 0 at very edges, 1 across the flat top of the pill
    const edgeL = Math.min(1, t / 0.085);
    const edgeR = Math.min(1, (1 - t) / 0.085);
    const envelope =
      edgeL * edgeL * (3 - 2 * edgeL) * (edgeR * edgeR * (3 - 2 * edgeR));
    // Gentle 5-mound organic snowbank silhouette (5.5px – 10.5px height)
    const mounds =
      7.4 +
      1.85 * Math.sin(t * Math.PI * 5.2 + 0.35) +
      1.15 * Math.cos(t * Math.PI * 10.4 - 0.6);
    pile[i] = Number((mounds * envelope).toFixed(2));
  }
  return pile;
}

export function samplePileHeight(pile, x, ledgeLeft, ledgeRight) {
  if (!pile || pile.length === 0) return 6;
  const span = Math.max(1, ledgeRight - ledgeLeft);
  const norm = Math.max(0, Math.min(1, (x - ledgeLeft) / span));
  const fIdx = norm * (pile.length - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(pile.length - 1, i0 + 1);
  const frac = fIdx - i0;
  return pile[i0] * (1 - frac) + pile[i1] * frac;
}

export function modifySnowPile(pile, x, delta, radiusPx, ledgeLeft, ledgeRight, minFloor = 3.2, maxCap = 15.5) {
  if (!pile || pile.length === 0) return;
  const span = Math.max(1, ledgeRight - ledgeLeft);
  const bins = pile.length;
  for (let i = 0; i < bins; i += 1) {
    const t = i / (bins - 1);
    const bx = ledgeLeft + t * span;
    const dist = Math.abs(bx - x);
    if (dist > radiusPx) continue;
    // Preserve tapered shoulders near the curved ends
    const edgeL = Math.min(1, t / 0.085);
    const edgeR = Math.min(1, (1 - t) / 0.085);
    const envelope = edgeL * edgeL * (3 - 2 * edgeL) * (edgeR * edgeR * (3 - 2 * edgeR));
    if (envelope < 0.08) continue;

    const falloff = 0.5 * (1 + Math.cos((dist / radiusPx) * Math.PI));
    const localMin = minFloor * envelope;
    const localMax = maxCap * envelope;
    pile[i] = Math.max(localMin, Math.min(localMax, pile[i] + delta * falloff));
  }
}

/**
 * Computes the geometry (stack centers, radii, total bounding box) of a Level 2 or Level 3 snowman
 * standing on the snow ledge at (x, groundY).
 */
export function getSnowmanGeometry(snowman, groundY) {
  const baseR = Math.max(9.5, Math.min(14.5, Number(snowman.baseR) || 12));
  const squash = snowman.chargeRatio ? 1 - snowman.chargeRatio * 0.14 : 1;
  const stretch = snowman.bounceAnim > 0 ? 1 + Math.sin(snowman.bounceAnim * Math.PI) * 0.12 : 1;
  const scaleY = squash * stretch;
  const scaleX = 1 / Math.sqrt(Math.max(0.75, scaleY));

  const baseY = groundY - baseR * 0.84 * scaleY;

  if (snowman.level >= 3) {
    const torsoR = Math.max(7.8, baseR * 0.74);
    const headR = Math.max(6.2, torsoR * 0.76);
    const torsoY = baseY - (baseR * 0.74 + torsoR * 0.68) * scaleY;
    const headY = torsoY - (torsoR * 0.74 + headR * 0.68) * scaleY;
    const neckY = torsoY - torsoR * 0.78 * scaleY;
    const topY = headY - headR * scaleY;
    return {
      baseR,
      torsoR,
      headR,
      baseY,
      torsoY,
      headY,
      neckY,
      topY,
      centerY: (topY + groundY) * 0.5,
      hitWidth: baseR * 2.5,
      hitHeight: groundY - topY + 8,
      scaleX,
      scaleY,
    };
  }

  const headR = Math.max(7.2, Math.min(11.2, Number(snowman.headR) || baseR * 0.74));
  const headY = baseY - (baseR * 0.76 + headR * 0.68) * scaleY;
  const topY = headY - headR * scaleY;
  return {
    baseR,
    torsoR: null,
    headR,
    baseY,
    torsoY: null,
    headY,
    neckY: baseY - baseR * 0.78 * scaleY,
    topY,
    centerY: (topY + groundY) * 0.5,
    hitWidth: baseR * 2.4,
    hitHeight: groundY - topY + 8,
    scaleX,
    scaleY,
  };
}

/**
 * Computes a clean ballistic launch velocity (vx, vy) from (startX, startY) to (targetX, targetY)
 * under SNOWMAN_GRAVITY so thrown snowballs arc gracefully and reliably strike aimed targets.
 */
export function computeThrowVelocity(startX, startY, targetX, targetY, power = 0.75) {
  const dx = targetX - startX;
  const dy = targetY - startY;
  const absDx = Math.max(36, Math.abs(dx));
  // Flight time scales smoothly with horizontal distance & charge power (0.34s – 0.68s)
  const clampedPower = Math.max(0.35, Math.min(1, Number(power) || 0.75));
  const flightTime = Math.max(
    0.32,
    Math.min(0.72, (absDx / (280 + clampedPower * 240)) + 0.18)
  );
  const vx = dx / flightTime;
  const vy = (dy - 0.5 * SNOWMAN_GRAVITY * flightTime * flightTime) / flightTime;
  return { vx, vy, flightTime };
}

/**
 * Pure Snowman Mini-Game State Machine — fully deterministic & unit-testable in Node.
 */
export class SnowmanGameEngine {
  constructor(width = 620, height = SNOWMAN_CANVAS_HEIGHT, options = {}) {
    this.width = Math.max(220, Number(width) || 620);
    this.height = Math.max(88, Number(height) || SNOWMAN_CANVAS_HEIGHT);
    this.ledgeOffsetBottom =
      typeof options.ledgeOffsetBottom === 'number'
        ? options.ledgeOffsetBottom
        : SNOWMAN_LEDGE_OFFSET_BOTTOM;
    this.ledgeInsetX =
      typeof options.ledgeInsetX === 'number'
        ? options.ledgeInsetX
        : SNOWMAN_LEDGE_INSET_X;
    this.responsiveMaxSnowmen = Boolean(options.responsiveMaxSnowmen);
    this.maxSnowmen = this.responsiveMaxSnowmen
      ? computeResponsiveMaxSnowmen(this.width)
      : Math.max(1, Number(options.maxSnowmen) || SNOWMAN_MAX_COUNT);

    this.ledgeY = this.height - this.ledgeOffsetBottom;
    this.ledgeLeft = this.ledgeInsetX;
    this.ledgeRight = Math.max(this.ledgeLeft + 80, this.width - this.ledgeInsetX);

    this.pile = createInitialSnowPile(SNOWMAN_PILE_BINS);
    this.nextId = 1;
    this.looseBalls = [];
    this.snowmen = [];
    this.thrownBalls = [];
    this.spray = [];
    this.rollingBall = null;
    this.chargingThrow = null;
    this.elapsedSec = 0;

    // Events queued during actions/steps for the controller (hints & subtle audio cues)
    this.pendingEvents = [];
  }

  configure(options = {}) {
    if (typeof options.ledgeOffsetBottom === 'number') {
      this.ledgeOffsetBottom = options.ledgeOffsetBottom;
    }
    if (typeof options.ledgeInsetX === 'number') {
      this.ledgeInsetX = options.ledgeInsetX;
    }
    if (typeof options.responsiveMaxSnowmen === 'boolean') {
      this.responsiveMaxSnowmen = options.responsiveMaxSnowmen;
    }
    if (this.responsiveMaxSnowmen) {
      this.maxSnowmen = computeResponsiveMaxSnowmen(this.width);
    } else if (typeof options.maxSnowmen === 'number') {
      this.maxSnowmen = Math.max(1, Math.round(options.maxSnowmen));
    }
    this.ledgeY = this.height - this.ledgeOffsetBottom;
    this.ledgeLeft = this.ledgeInsetX;
    this.ledgeRight = Math.max(this.ledgeLeft + 80, this.width - this.ledgeInsetX);
  }

  resize(width, height = this.height) {
    const nextW = Math.max(220, Number(width) || this.width);
    const nextH = Math.max(88, Number(height) || this.height);
    const prevSpan = Math.max(1, this.ledgeRight - this.ledgeLeft);
    const prevLeft = this.ledgeLeft;

    this.width = nextW;
    this.height = nextH;
    if (this.responsiveMaxSnowmen) {
      this.maxSnowmen = computeResponsiveMaxSnowmen(this.width);
    }
    this.ledgeY = this.height - this.ledgeOffsetBottom;
    this.ledgeLeft = this.ledgeInsetX;
    this.ledgeRight = Math.max(this.ledgeLeft + 80, this.width - this.ledgeInsetX);
    const nextSpan = Math.max(1, this.ledgeRight - this.ledgeLeft);

    const remapX = (x) => {
      const norm = Math.max(0, Math.min(1, (x - prevLeft) / prevSpan));
      return this.ledgeLeft + norm * nextSpan;
    };

    for (const b of this.looseBalls) {
      b.x = remapX(b.x);
      b.y = this.getSurfaceY(b.x) - b.r;
    }
    for (const s of this.snowmen) {
      s.x = remapX(s.x);
    }
    if (this.rollingBall) {
      this.rollingBall.x = remapX(this.rollingBall.x);
      this.rollingBall.y = this.getSurfaceY(this.rollingBall.x) - this.rollingBall.r;
    }
  }

  reset() {
    this.pile = createInitialSnowPile(SNOWMAN_PILE_BINS);
    this.looseBalls = [];
    this.snowmen = [];
    this.thrownBalls = [];
    this.spray = [];
    this.rollingBall = null;
    this.chargingThrow = null;
    this.pendingEvents = [];
  }

  drainEvents() {
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents.slice();
    this.pendingEvents.length = 0;
    return out;
  }

  _emit(type, payload = {}) {
    this.pendingEvents.push({ type, ...payload });
  }

  clampLedgeX(x, pad = 8) {
    return Math.max(this.ledgeLeft + pad, Math.min(this.ledgeRight - pad, Number(x) || this.ledgeLeft));
  }

  getSurfaceY(x) {
    const h = samplePileHeight(this.pile, x, this.ledgeLeft, this.ledgeRight);
    return this.ledgeY - h * 0.72;
  }

  onSnowflakeLanded(x) {
    if (x >= this.ledgeLeft && x <= this.ledgeRight) {
      modifySnowPile(this.pile, x, 0.14, 14, this.ledgeLeft, this.ledgeRight);
    }
  }

  spawnSpray(x, y, count = 12, options = {}) {
    const speedMin = Number(options.speedMin) || 35;
    const speedMax = Number(options.speedMax) || 145;
    const color = options.color || null;
    const maxParticles = 140;
    for (let i = 0; i < count; i += 1) {
      if (this.spray.length >= maxParticles) {
        this.spray.shift();
      }
      const angle =
        options.upwardBias
          ? -Math.PI * (0.12 + Math.random() * 0.76)
          : (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.5;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const isAccent = Boolean(color && i % 4 === 0);
      this.spray.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (options.lift || 25),
        r: isAccent ? 2.2 + Math.random() * 1.4 : 1.4 + Math.random() * 2.4,
        age: 0,
        maxAge: 0.35 + Math.random() * 0.42,
        color: isAccent ? color : i % 2 === 0 ? '#FFFFFF' : '#BAE6FD',
      });
    }
  }

  /**
   * Finds a built snowman hit at canvas coordinates (x, y), prioritizing closest center.
   */
  findSnowmanAt(x, y, extraPad = 8) {
    let best = null;
    let bestDist = Infinity;
    for (const s of this.snowmen) {
      const groundY = this.getSurfaceY(s.x);
      const geom = getSnowmanGeometry(s, groundY);
      const halfW = geom.baseR + extraPad;
      if (
        x >= s.x - halfW &&
        x <= s.x + halfW &&
        y >= geom.topY - extraPad &&
        y <= groundY + 10
      ) {
        const d = Math.hypot(x - s.x, y - geom.centerY);
        if (d < bestDist) {
          bestDist = d;
          best = s;
        }
      }
    }
    return best;
  }

  /**
   * Finds the best rival target snowman for a thrower, respecting manual aim direction if dragged.
   */
  findThrowTarget(thrower, aimX = null) {
    const rivals = this.snowmen.filter((s) => s.id !== thrower.id);
    if (rivals.length === 0) return null;

    // If the user dragged noticeably left or right while holding, prefer rivals on that side
    if (typeof aimX === 'number' && Math.abs(aimX - thrower.x) > 22) {
      const dir = Math.sign(aimX - thrower.x);
      const directional = rivals.filter((r) => Math.sign(r.x - thrower.x) === dir);
      const pool = directional.length > 0 ? directional : rivals;
      let best = pool[0];
      let bestScore = Math.abs(pool[0].x - aimX);
      for (const r of pool) {
        const score = Math.abs(r.x - aimX);
        if (score < bestScore) {
          bestScore = score;
          best = r;
        }
      }
      return best;
    }

    // Default: nearest rival snowman
    let nearest = rivals[0];
    let minDist = Math.abs(rivals[0].x - thrower.x);
    for (const r of rivals) {
      const dist = Math.abs(r.x - thrower.x);
      if (dist < minDist) {
        minDist = dist;
        nearest = r;
      }
    }
    return nearest;
  }

  beginPointerDown(x, y, preferredSnowmanId = null) {
    const targetSnowman =
      (preferredSnowmanId != null
        ? this.snowmen.find((s) => s.id === preferredSnowmanId)
        : null) || this.findSnowmanAt(x, y, 10);

    if (targetSnowman) {
      const rival = this.findThrowTarget(targetSnowman, x);
      if (rival) {
        targetSnowman.facing = rival.x >= targetSnowman.x ? 1 : -1;
      }
      this.chargingThrow = {
        snowmanId: targetSnowman.id,
        holdSec: 0,
        aimX: x,
        aimY: y,
        draggedAim: false,
        targetId: rival ? rival.id : null,
      };
      targetSnowman.chargeRatio = 0.08;
      this._emit('sound', { cue: 'crunch' });
      return { mode: 'throw', snowmanId: targetSnowman.id };
    }

    // Start rolling a fresh snowball on the snow ledge
    const clampedX = this.clampLedgeX(x, 10);
    const surfaceY = this.getSurfaceY(clampedX);
    this.rollingBall = {
      x: clampedX,
      y: surfaceY - SNOWMAN_BALL_MIN_R,
      r: SNOWMAN_BALL_MIN_R,
      distanceRolled: 0,
      sprayAccum: 0,
      soundAccum: 0,
      vx: 0,
      spin: 0,
    };
    this.spawnSpray(clampedX, surfaceY, 4, { upwardBias: true, speedMin: 20, speedMax: 65 });
    this._emit('sound', { cue: 'crunch' });
    return { mode: 'roll' };
  }

  movePointer(x, y) {
    if (this.chargingThrow) {
      const thrower = this.snowmen.find((s) => s.id === this.chargingThrow.snowmanId);
      if (!thrower) {
        this.chargingThrow = null;
        return;
      }
      this.chargingThrow.aimX = x;
      this.chargingThrow.aimY = y;
      if (Math.abs(x - thrower.x) > 22) {
        this.chargingThrow.draggedAim = true;
        thrower.facing = x >= thrower.x ? 1 : -1;
      }
      const rival = this.findThrowTarget(
        thrower,
        this.chargingThrow.draggedAim ? x : null
      );
      this.chargingThrow.targetId = rival ? rival.id : null;
      if (rival) {
        thrower.facing = rival.x >= thrower.x ? 1 : -1;
      }
      return;
    }

    if (this.rollingBall) {
      const nextX = this.clampLedgeX(x, Math.max(8, this.rollingBall.r));
      const dx = nextX - this.rollingBall.x;
      const absDx = Math.abs(dx);
      if (absDx < 0.25) return;

      this.rollingBall.x = nextX;
      this.rollingBall.distanceRolled += absDx;
      this.rollingBall.vx = dx * 18;
      this.rollingBall.spin += dx / Math.max(4, this.rollingBall.r);

      // Grow smoothly from 5.5px up to 15px as user rolls across the snow
      const nextR = Math.min(
        SNOWMAN_BALL_MAX_R,
        SNOWMAN_BALL_MIN_R + this.rollingBall.distanceRolled * 0.088
      );
      this.rollingBall.r = Number(nextR.toFixed(2));
      const surfaceY = this.getSurfaceY(nextX);
      this.rollingBall.y = surfaceY - this.rollingBall.r;

      // Scoop subtly from the snow heightmap & kick up crisp spray
      modifySnowPile(this.pile, nextX, -Math.min(0.45, absDx * 0.016), this.rollingBall.r + 8, this.ledgeLeft, this.ledgeRight);

      this.rollingBall.sprayAccum += absDx;
      if (this.rollingBall.sprayAccum >= 11) {
        this.rollingBall.sprayAccum = 0;
        this.spawnSpray(nextX - Math.sign(dx) * this.rollingBall.r * 0.6, surfaceY, 2, {
          upwardBias: true,
          speedMin: 22,
          speedMax: 72,
        });
      }

      this.rollingBall.soundAccum += absDx;
      if (this.rollingBall.soundAccum >= 48) {
        this.rollingBall.soundAccum = 0;
        this._emit('sound', { cue: 'crunch' });
      }
    }
  }

  endPointer() {
    if (this.chargingThrow) {
      const state = this.chargingThrow;
      this.chargingThrow = null;
      const thrower = this.snowmen.find((s) => s.id === state.snowmanId);
      if (!thrower) return { action: 'none' };

      const power = Math.max(0.35, Math.min(1, 0.35 + state.holdSec * 0.95));
      thrower.chargeRatio = 0;
      thrower.throwRecoil = 1.0;

      const rival =
        (state.targetId != null
          ? this.snowmen.find((s) => s.id === state.targetId)
          : null) ||
        this.findThrowTarget(thrower, state.draggedAim ? state.aimX : null);

      const groundY = this.getSurfaceY(thrower.x);
      const geom = getSnowmanGeometry(thrower, groundY);
      const launchX = thrower.x + thrower.facing * (geom.baseR * 0.85);
      const launchY = geom.neckY - 2;

      let targetX;
      let targetY;
      if (rival) {
        const rivalGroundY = this.getSurfaceY(rival.x);
        const rivalGeom = getSnowmanGeometry(rival, rivalGroundY);
        targetX = rival.x;
        targetY = rivalGeom.centerY - 2;
        thrower.facing = rival.x >= thrower.x ? 1 : -1;
      } else {
        // Solo snowman playful lob across the composer snow ledge
        const dir =
          state.draggedAim && Math.abs(state.aimX - thrower.x) > 16
            ? Math.sign(state.aimX - thrower.x)
            : thrower.x > (this.ledgeLeft + this.ledgeRight) * 0.5
              ? -1
              : 1;
        thrower.facing = dir;
        targetX = this.clampLedgeX(thrower.x + dir * (130 + power * 150), 14);
        targetY = this.getSurfaceY(targetX) - 6;
      }

      const { vx, vy } = computeThrowVelocity(launchX, launchY, targetX, targetY, power);

      this.thrownBalls.push({
        id: this.nextId++,
        throwerId: thrower.id,
        x: launchX,
        y: launchY,
        vx,
        vy,
        r: 5.5,
        age: 0,
        trail: [],
      });

      this.spawnSpray(launchX, launchY, 6, { speedMin: 25, speedMax: 75 });
      this._emit('sound', { cue: 'whoosh' });
      return { action: 'throw', throwerId: thrower.id, targetId: rival ? rival.id : null };
    }

    if (this.rollingBall) {
      const rb = this.rollingBall;
      this.rollingBall = null;

      // Ensure even a tiny tap-drag forms a usable snowball (min 7.2px on release)
      const releasedRadius = Math.max(7.2, Math.min(SNOWMAN_BALL_MAX_R, rb.r));
      const ball = {
        id: this.nextId++,
        x: this.clampLedgeX(rb.x, releasedRadius + 2),
        y: rb.y - 3,
        vx: Math.max(-75, Math.min(75, rb.vx * 0.14)),
        vy: -52, // Soft hop before settling onto the snow ledge
        r: releasedRadius,
        settled: false,
        bounces: 0,
      };

      // Check immediate stack opportunity if released right over a snowman or loose ball
      const stackedResult = this._tryStackBall(ball, true);
      if (stackedResult) {
        return stackedResult;
      }

      this.looseBalls.push(ball);
      if (this.looseBalls.length > 5) {
        this.looseBalls.shift();
      }
      return { action: 'drop', ballId: ball.id };
    }

    return { action: 'none' };
  }

  _tryStackBall(ball, immediate = false) {
    const proxPad = immediate ? 18 : 13;

    // Priority 1: Upgrade an existing Level 2 Snowman -> Level 3 Scarf Snowman
    let nearestL2 = null;
    let nearestL2Dist = Infinity;
    for (const s of this.snowmen) {
      if (s.level >= 3) continue;
      const dist = Math.abs(ball.x - s.x);
      const threshold = s.baseR + ball.r + proxPad;
      if (dist <= threshold && dist < nearestL2Dist) {
        nearestL2Dist = dist;
        nearestL2 = s;
      }
    }

    if (nearestL2) {
      nearestL2.level = 3;
      nearestL2.bounceAnim = 1.0;
      const groundY = this.getSurfaceY(nearestL2.x);
      const geom = getSnowmanGeometry(nearestL2, groundY);
      this.spawnSpray(nearestL2.x, geom.neckY, 16, {
        upwardBias: true,
        speedMin: 35,
        speedMax: 115,
        color: '#FB923C',
      });
      this._emit('sound', { cue: 'crunch' });
      this._emit('hint', { text: SNOWMAN_HINTS.SCARF, reason: 'scarf' });
      return { action: 'upgrade_scarf', snowmanId: nearestL2.id };
    }

    // Priority 2: Stack onto an existing loose snowball -> Build Level 2 Snowman
    if (this.snowmen.length < this.maxSnowmen) {
      let nearestIdx = -1;
      let nearestDist = Infinity;
      for (let i = 0; i < this.looseBalls.length; i += 1) {
        const other = this.looseBalls[i];
        if (other.id === ball.id) continue;
        const dist = Math.abs(ball.x - other.x);
        const threshold = other.r + ball.r + proxPad;
        if (dist <= threshold && dist < nearestDist) {
          nearestDist = dist;
          nearestIdx = i;
        }
      }

      if (nearestIdx !== -1) {
        const base = this.looseBalls[nearestIdx];
        this.looseBalls.splice(nearestIdx, 1);

        const baseR = Math.max(10.5, Math.min(14.2, Math.max(base.r, ball.r)));
        const headR = Math.max(7.6, Math.min(baseR * 0.78, Math.min(base.r, ball.r) * 0.92 + 1.2));
        // Keep snowmen comfortably spaced so they never overlap awkwardly
        const placedX = this._findSpacedSnowmanX(base.x, baseR);

        const newSnowman = {
          id: this.nextId++,
          x: placedX,
          baseR: Number(baseR.toFixed(2)),
          headR: Number(headR.toFixed(2)),
          level: 2,
          facing: placedX > (this.ledgeLeft + this.ledgeRight) * 0.5 ? -1 : 1,
          bounceAnim: 1.0,
          hitWobble: 0,
          chargeRatio: 0,
          throwRecoil: 0,
          scarfPhase: Math.random() * Math.PI * 2,
        };

        // Face existing rival if one is present
        if (this.snowmen.length > 0) {
          const rival = this.snowmen[this.snowmen.length - 1];
          newSnowman.facing = rival.x >= newSnowman.x ? 1 : -1;
          rival.facing = newSnowman.x >= rival.x ? 1 : -1;
        }

        this.snowmen.push(newSnowman);
        const groundY = this.getSurfaceY(newSnowman.x);
        this.spawnSpray(newSnowman.x, groundY - baseR, 14, {
          upwardBias: true,
          speedMin: 30,
          speedMax: 105,
        });
        this._emit('sound', { cue: 'crunch' });
        this._emit('hint', { text: SNOWMAN_HINTS.BUILT, reason: 'built' });
        return { action: 'build_snowman', snowmanId: newSnowman.id };
      }
    }

    return null;
  }

  _findSpacedSnowmanX(preferredX, baseR) {
    let x = this.clampLedgeX(preferredX, baseR + 6);
    const minSpacing = baseR * 2.4 + 12;
    for (let pass = 0; pass < 3; pass += 1) {
      for (const s of this.snowmen) {
        const diff = x - s.x;
        if (Math.abs(diff) < minSpacing) {
          const pushDir = diff >= 0 ? 1 : -1;
          x = this.clampLedgeX(s.x + pushDir * minSpacing, baseR + 6);
        }
      }
    }
    return x;
  }

  /**
   * Advances physics by dtSec (clamped to <= 0.05s for stability).
   */
  step(dtSec) {
    const dt = Math.max(0, Math.min(0.05, Number(dtSec) || 0));
    if (dt === 0) return;
    this.elapsedSec += dt;

    // 1. Update charging throw state
    if (this.chargingThrow) {
      this.chargingThrow.holdSec += dt;
      const thrower = this.snowmen.find((s) => s.id === this.chargingThrow.snowmanId);
      if (thrower) {
        thrower.chargeRatio = Math.min(1, 0.1 + this.chargingThrow.holdSec * 1.35);
      } else {
        this.chargingThrow = null;
      }
    }

    // 2. Animate snowmen bounce/wobble/recoil
    for (const s of this.snowmen) {
      if (s.bounceAnim > 0) s.bounceAnim = Math.max(0, s.bounceAnim - dt * 3.4);
      if (s.hitWobble > 0) s.hitWobble = Math.max(0, s.hitWobble - dt * 2.8);
      if (s.throwRecoil > 0) s.throwRecoil = Math.max(0, s.throwRecoil - dt * 3.8);
    }

    // 3. Step loose balls (light gravity + soft settle bounce + stack check)
    for (let i = this.looseBalls.length - 1; i >= 0; i -= 1) {
      const b = this.looseBalls[i];
      if (!b.settled) {
        b.vy += SNOWMAN_GRAVITY * dt;
        b.x = this.clampLedgeX(b.x + b.vx * dt, b.r + 2);
        b.vx *= Math.pow(0.08, dt);
        b.y += b.vy * dt;

        const floorY = this.getSurfaceY(b.x) - b.r;
        if (b.y >= floorY) {
          b.y = floorY;
          if (Math.abs(b.vy) > 48 && b.bounces < 2) {
            b.vy = -b.vy * 0.28;
            b.bounces += 1;
            this.spawnSpray(b.x, floorY + b.r, 3, { upwardBias: true, speedMin: 18, speedMax: 52 });
          } else {
            b.vy = 0;
            b.vx = 0;
            b.settled = true;
            // Check stacking once settled
            this.looseBalls.splice(i, 1);
            const stacked = this._tryStackBall(b, false);
            if (!stacked) {
              this.looseBalls.splice(i, 0, b);
            }
          }
        }
      } else {
        // Keep gently resting atop the live snow heightmap
        b.y = this.getSurfaceY(b.x) - b.r;
      }
    }

    // 4. Step thrown snowballs & check collisions with rival snowmen
    for (let i = this.thrownBalls.length - 1; i >= 0; i -= 1) {
      const tb = this.thrownBalls[i];
      tb.age += dt;
      tb.trail.push({ x: tb.x, y: tb.y });
      if (tb.trail.length > 7) tb.trail.shift();

      tb.vy += SNOWMAN_GRAVITY * dt;
      tb.x += tb.vx * dt;
      tb.y += tb.vy * dt;

      // Check collision with rival snowmen
      let collided = false;
      for (let j = this.snowmen.length - 1; j >= 0; j -= 1) {
        const target = this.snowmen[j];
        if (target.id === tb.throwerId && tb.age < 0.14) continue;
        const groundY = this.getSurfaceY(target.x);
        const geom = getSnowmanGeometry(target, groundY);
        const hitBase =
          Math.hypot(tb.x - target.x, tb.y - geom.baseY) <= geom.baseR + tb.r + 3;
        const hitTorso =
          geom.torsoR != null &&
          Math.hypot(tb.x - target.x, tb.y - geom.torsoY) <= geom.torsoR + tb.r + 3;
        const hitHead =
          Math.hypot(tb.x - target.x, tb.y - geom.headY) <= geom.headR + tb.r + 3;

        if (hitBase || hitTorso || hitHead) {
          collided = true;
          this.thrownBalls.splice(i, 1);

          if (target.level >= 3) {
            // Level 3 Scarf Snowman -> Downgrade to Level 2 (knock scarf off)
            target.level = 2;
            target.hitWobble = 1.0;
            this.spawnSpray(target.x, geom.neckY, 20, {
              speedMin: 45,
              speedMax: 150,
              color: '#F97316',
            });
            modifySnowPile(this.pile, target.x, 1.4, 18, this.ledgeLeft, this.ledgeRight);
            this._emit('sound', { cue: 'pop' });
            this._emit('hint', { text: SNOWMAN_HINTS.DIRECT_HIT, reason: 'direct_hit' });
          } else {
            // Level 2 Snowman -> Knockout! Remove & dramatic ~38-particle snow burst + pile deposit
            this.snowmen.splice(j, 1);
            this.spawnSpray(target.x, geom.centerY, 38, {
              speedMin: 40,
              speedMax: 185,
              lift: 42,
            });
            modifySnowPile(this.pile, target.x, 4.2, 26, this.ledgeLeft, this.ledgeRight);
            this._emit('sound', { cue: 'knockout' });
            this._emit('hint', { text: SNOWMAN_HINTS.KNOCKOUT, reason: 'knockout' });
          }
          break;
        }
      }
      if (collided) continue;

      // Splash on ledge or out of bounds
      const surfaceY = this.getSurfaceY(tb.x);
      if (
        tb.y >= surfaceY ||
        tb.x < -20 ||
        tb.x > this.width + 20 ||
        tb.y > this.height + 20
      ) {
        if (tb.x >= this.ledgeLeft && tb.x <= this.ledgeRight) {
          this.spawnSpray(tb.x, Math.min(tb.y, surfaceY), 10, {
            upwardBias: true,
            speedMin: 25,
            speedMax: 95,
          });
          modifySnowPile(this.pile, tb.x, 1.2, 16, this.ledgeLeft, this.ledgeRight);
          this._emit('sound', { cue: 'crunch' });
        }
        this.thrownBalls.splice(i, 1);
      }
    }

    // 5. Step snow spray particles
    for (let i = this.spray.length - 1; i >= 0; i -= 1) {
      const p = this.spray[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.spray.splice(i, 1);
        continue;
      }
      p.vy += SNOWMAN_GRAVITY * 0.58 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }
}

/**
 * Tiny zero-dependency Web Audio API procedural snow sound synthesizer.
 * Lazily unlocked only on a user pointer gesture, kept whisper-quiet (gain <= 0.075),
 * and fully guarded in try/catch.
 */
class SnowSoundSynth {
  constructor() {
    this.ctx = null;
  }

  unlock() {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Audio unavailable or blocked; fail silently
    }
  }

  play(cue) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      if (cue === 'crunch') {
        this._noiseBurst(now, 0.048, 1250, 0.045);
      } else if (cue === 'whoosh') {
        this._noiseSweep(now, 0.11, 520, 1550, 0.055);
      } else if (cue === 'pop') {
        this._softPop(now, 240, 110, 0.09, 0.07);
        this._noiseBurst(now, 0.06, 1400, 0.045);
      } else if (cue === 'knockout') {
        this._softPop(now, 180, 68, 0.15, 0.075);
        this._noiseBurst(now + 0.015, 0.14, 980, 0.065);
      }
    } catch {
      // Never propagate audio errors
    }
  }

  _noiseBurst(startTime, duration, freq, peakGain) {
    const ctx = this.ctx;
    const sampleCount = Math.max(128, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, startTime);
    filter.Q.setValueAtTime(1.4, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  _noiseSweep(startTime, duration, startFreq, endFreq, peakGain) {
    const ctx = this.ctx;
    const sampleCount = Math.max(256, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      const env = Math.sin((i / sampleCount) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(startFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration * 0.6);
    filter.frequency.exponentialRampToValueAtTime(startFreq * 0.85, startTime + duration);
    filter.Q.setValueAtTime(1.8, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + duration * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  _softPop(startTime, startFreq, endFreq, duration, peakGain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  close() {
    if (this.ctx) {
      try {
        this.ctx.close().catch(() => {});
      } catch {
        // Ignore close errors
      }
      this.ctx = null;
    }
  }
}

function drawSixPointedCrystal(ctx, x, y, size, rotation, alpha, isDark) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);

  // Soft icy halo behind crystal (GPU/CPU-lightweight alternative to shadowBlur)
  ctx.globalAlpha = alpha * (isDark ? 0.24 : 0.16);
  ctx.fillStyle = isDark ? '#BAE6FD' : '#38BDF8';
  ctx.beginPath();
  ctx.arc(0, 0, size * 1.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = isDark ? '#F0F9FF' : '#0284C7';
  ctx.lineWidth = Math.max(0.85, size * 0.17);
  ctx.lineCap = 'round';

  const arm = size;
  const branchOrigin = arm * 0.56;
  const branchLen = arm * 0.34;

  for (let i = 0; i < 6; i += 1) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -arm);
    ctx.moveTo(0, -branchOrigin);
    ctx.lineTo(-branchLen * 0.65, -(branchOrigin + branchLen * 0.65));
    ctx.moveTo(0, -branchOrigin);
    ctx.lineTo(branchLen * 0.65, -(branchOrigin + branchLen * 0.65));
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.fillStyle = isDark ? '#FFFFFF' : '#E0F2FE';
  ctx.arc(0, 0, Math.max(0.7, size * 0.16), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawShadedSnowSphere(ctx, x, y, r, isDark, scaleX = 1, scaleY = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scaleX, scaleY);

  // Subtle ambient icy rim halo
  ctx.beginPath();
  ctx.arc(0, 0.5, r + 1.4, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? 'rgba(186, 230, 253, 0.14)' : 'rgba(14, 116, 144, 0.10)';
  ctx.fill();

  const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.12, 0, 0, r * 1.08);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.58, '#E6F3FF');
  grad.addColorStop(1, '#BBD9F5');

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Crisp subtle frosty rim so spheres stay legible on both dark & light backgrounds
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.52)' : 'rgba(125, 211, 252, 0.78)';
  ctx.stroke();

  ctx.restore();
}

function drawDynamicSnowCap(ctx, engine, isDark) {
  const { pile, ledgeLeft, ledgeRight, ledgeY } = engine;
  const bins = pile.length;
  const span = Math.max(1, ledgeRight - ledgeLeft);
  if (bins < 4) return;

  const pts = [];
  for (let i = 0; i < bins; i += 1) {
    const t = i / (bins - 1);
    const x = ledgeLeft + t * span;
    const h = pile[i];
    pts.push({ x, y: ledgeY - h });
  }

  const traceSnowCapPath = (offsetY = 0) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, ledgeY + 5 + offsetY);
    for (let i = 0; i < pts.length; i += 1) {
      const prev = pts[Math.max(0, i - 1)];
      const cur = pts[i];
      const midX = (prev.x + cur.x) * 0.5;
      const midY = (prev.y + cur.y) * 0.5 + offsetY;
      if (i === 0) {
        ctx.lineTo(cur.x, cur.y + offsetY);
      } else {
        ctx.quadraticCurveTo(prev.x, prev.y + offsetY, midX, midY);
      }
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y + offsetY);
    ctx.lineTo(last.x, ledgeY + 5 + offsetY);
    for (let i = bins - 1; i >= 0; i -= 4) {
      const t = i / (bins - 1);
      const x = ledgeLeft + t * span;
      const edgeL = Math.min(1, t / 0.08);
      const edgeR = Math.min(1, (1 - t) / 0.08);
      const env = edgeL * edgeR;
      const drape = (2.8 + 1.3 * Math.sin(t * Math.PI * 7.5)) * env;
      ctx.lineTo(x, ledgeY + drape + offsetY);
    }
    ctx.closePath();
  };

  ctx.save();

  // Soft frosted outer glow behind the snowbank (zero shadowBlur overhead)
  traceSnowCapPath(-1.2);
  ctx.fillStyle = isDark ? 'rgba(186, 230, 253, 0.22)' : 'rgba(14, 165, 233, 0.14)';
  ctx.fill();

  // Main shaded snowbank (#FFFFFF -> #E6F3FF -> #BBD9F5)
  traceSnowCapPath(0);
  const capGrad = ctx.createLinearGradient(0, ledgeY - 14, 0, ledgeY + 5);
  capGrad.addColorStop(0, '#FFFFFF');
  capGrad.addColorStop(0.55, '#E6F3FF');
  capGrad.addColorStop(1, '#BBD9F5');
  ctx.fillStyle = capGrad;
  ctx.fill();

  // Crisp sunlit white crest highlight along the snow mounds
  ctx.beginPath();
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const midX = (prev.x + cur.x) * 0.5;
    const midY = (prev.y + cur.y) * 0.5 + 0.6;
    if (i === 1) {
      ctx.moveTo(cur.x, cur.y + 0.6);
    } else {
      ctx.quadraticCurveTo(prev.x, prev.y + 0.6, midX, midY);
    }
  }
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 1.15;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.restore();
}

function drawSnowman(ctx, snowman, engine, isDark) {
  const groundY = engine.getSurfaceY(snowman.x);
  const geom = getSnowmanGeometry(snowman, groundY);
  const leanAngle =
    (snowman.chargeRatio ? -snowman.facing * snowman.chargeRatio * 0.18 : 0) +
    (snowman.throwRecoil ? snowman.facing * snowman.throwRecoil * 0.22 : 0) +
    (snowman.hitWobble ? Math.sin(snowman.hitWobble * Math.PI * 5) * 0.16 * snowman.hitWobble : 0);

  ctx.save();
  ctx.translate(snowman.x, groundY);
  ctx.rotate(leanAngle);
  ctx.translate(-snowman.x, -groundY);

  // Soft snow-ledge contact shadow
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(snowman.x, groundY + 0.5, geom.baseR * 0.95, 2.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.42)' : 'rgba(14, 116, 144, 0.16)';
  ctx.fill();
  ctx.restore();

  // Base sphere
  drawShadedSnowSphere(ctx, snowman.x, geom.baseY, geom.baseR, isDark, geom.scaleX, geom.scaleY);

  // Coal buttons on base/torso
  const btnColor = '#1E293B';
  if (snowman.level >= 3 && geom.torsoR != null) {
    drawShadedSnowSphere(ctx, snowman.x, geom.torsoY, geom.torsoR, isDark, geom.scaleX, geom.scaleY);
    ctx.fillStyle = btnColor;
    ctx.beginPath();
    ctx.arc(snowman.x + snowman.facing * 1.4, geom.torsoY - 1.5, 1.15, 0, Math.PI * 2);
    ctx.arc(snowman.x + snowman.facing * 1.4, geom.torsoY + 2.6, 1.15, 0, Math.PI * 2);
    ctx.arc(snowman.x + snowman.facing * 1.4, geom.baseY - 1.5, 1.25, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = btnColor;
    ctx.beginPath();
    ctx.arc(snowman.x + snowman.facing * 1.5, geom.baseY - 2.6, 1.2, 0, Math.PI * 2);
    ctx.arc(snowman.x + snowman.facing * 1.5, geom.baseY + 2.0, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head sphere
  drawShadedSnowSphere(ctx, snowman.x, geom.headY, geom.headR, isDark, geom.scaleX, geom.scaleY);

  // Level 3 Cozy Orange-Red Knitted Scarf wrapping cleanly around neck with fluttering tails
  if (snowman.level >= 3) {
    const wave = Math.sin(engine.elapsedSec * 4.2 + snowman.scarfPhase) * 2.2;
    const scarfY = geom.neckY;
    const halfNeck = geom.headR * 0.96;

    ctx.save();
    // Fluttering scarf tails trailing behind facing direction
    const tailDir = -snowman.facing;
    const tailStartX = snowman.x + tailDir * (halfNeck * 0.55);
    ctx.beginPath();
    ctx.moveTo(tailStartX, scarfY + 1);
    ctx.quadraticCurveTo(
      tailStartX + tailDir * 6,
      scarfY + 5 + wave * 0.5,
      tailStartX + tailDir * 11,
      scarfY + 9 + wave
    );
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Second shorter scarf tail
    ctx.beginPath();
    ctx.moveTo(tailStartX + tailDir * 1.5, scarfY + 1.5);
    ctx.quadraticCurveTo(
      tailStartX + tailDir * 4.5,
      scarfY + 7 - wave * 0.4,
      tailStartX + tailDir * 7.5,
      scarfY + 11.5 - wave * 0.5
    );
    ctx.strokeStyle = '#F97316';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Knitted neck wrap band
    ctx.beginPath();
    ctx.moveTo(snowman.x - halfNeck, scarfY);
    ctx.quadraticCurveTo(snowman.x, scarfY + 2.8, snowman.x + halfNeck, scarfY);
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Subtle warm cream knit highlight stripes
    ctx.beginPath();
    ctx.moveTo(snowman.x - halfNeck * 0.55, scarfY + 0.9);
    ctx.lineTo(snowman.x - halfNeck * 0.15, scarfY + 1.4);
    ctx.moveTo(snowman.x + halfNeck * 0.25, scarfY + 1.2);
    ctx.lineTo(snowman.x + halfNeck * 0.62, scarfY + 0.7);
    ctx.strokeStyle = '#FED7AA';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // Tiny coal eyes
  const eyeY = geom.headY - geom.headR * 0.18;
  const eyeCenterX = snowman.x + snowman.facing * (geom.headR * 0.22);
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(eyeCenterX - 2.2, eyeY, 1.1, 0, Math.PI * 2);
  ctx.arc(eyeCenterX + 2.2, eyeY, 1.1, 0, Math.PI * 2);
  ctx.fill();

  // Tiny crisp orange carrot nose
  const noseY = geom.headY + geom.headR * 0.08;
  const noseBaseX = snowman.x + snowman.facing * (geom.headR * 0.28);
  ctx.beginPath();
  ctx.moveTo(noseBaseX, noseY - 1.3);
  ctx.lineTo(noseBaseX + snowman.facing * 5.6, noseY + 0.2);
  ctx.lineTo(noseBaseX, noseY + 1.5);
  ctx.closePath();
  ctx.fillStyle = '#F97316';
  ctx.fill();

  // While charging a throw, show a ready snowball held by the snowman
  if (snowman.chargeRatio > 0.05) {
    const holdX = snowman.x - snowman.facing * (geom.baseR * 0.72);
    const holdY = geom.neckY - 2;
    drawShadedSnowSphere(ctx, holdX, holdY, 4.2 + snowman.chargeRatio * 1.4, isDark);
  }

  ctx.restore();
}

function drawThrowArcPreview(ctx, engine, isDark) {
  if (!engine.chargingThrow) return;
  const state = engine.chargingThrow;
  const thrower = engine.snowmen.find((s) => s.id === state.snowmanId);
  if (!thrower) return;

  const power = Math.max(0.35, Math.min(1, 0.35 + state.holdSec * 0.95));
  const rival =
    (state.targetId != null
      ? engine.snowmen.find((s) => s.id === state.targetId)
      : null) ||
    engine.findThrowTarget(thrower, state.draggedAim ? state.aimX : null);

  const groundY = engine.getSurfaceY(thrower.x);
  const geom = getSnowmanGeometry(thrower, groundY);
  const launchX = thrower.x + thrower.facing * (geom.baseR * 0.85);
  const launchY = geom.neckY - 2;

  let targetX;
  let targetY;
  if (rival) {
    const rivalGroundY = engine.getSurfaceY(rival.x);
    const rivalGeom = getSnowmanGeometry(rival, rivalGroundY);
    targetX = rival.x;
    targetY = rivalGeom.centerY - 2;
  } else {
    const dir =
      state.draggedAim && Math.abs(state.aimX - thrower.x) > 16
        ? Math.sign(state.aimX - thrower.x)
        : thrower.x > (engine.ledgeLeft + engine.ledgeRight) * 0.5
          ? -1
          : 1;
    targetX = engine.clampLedgeX(thrower.x + dir * (130 + power * 150), 14);
    targetY = engine.getSurfaceY(targetX) - 6;
  }

  const { vx, vy, flightTime } = computeThrowVelocity(launchX, launchY, targetX, targetY, power);

  ctx.save();
  const steps = 11;
  for (let i = 1; i <= steps; i += 1) {
    const t = (i / (steps + 1)) * flightTime;
    const px = launchX + vx * t;
    const py = launchY + vy * t + 0.5 * SNOWMAN_GRAVITY * t * t;
    const alpha = (1 - i / (steps + 3)) * (isDark ? 0.68 : 0.62);
    ctx.beginPath();
    ctx.arc(px, py, 1.85, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? `rgba(186, 230, 253, ${alpha.toFixed(2)})` : `rgba(2, 132, 199, ${alpha.toFixed(2)})`;
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Unified 60fps Canvas Controller for NutriSense AI Copilot:
 * Renders the existing 3-layer downward snowfall + interactive dynamic snow cap +
 * Roll / Stack / Throw Snowman Mini-Game in ONE lightweight rAF loop, while confining
 * pointer events strictly to the narrow snow-ledge strip & standing snowmen hitboxes.
 */
export class WinterSnowmanGameController {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.hitboxLayer = null;
    this.onHint = null;

    this.engine = new SnowmanGameEngine(620, SNOWMAN_CANVAS_HEIGHT);
    this.sound = new SnowSoundSynth();
    this.flakes = [];
    this.shimmers = [];

    this.rafId = null;
    this.resizeObserver = null;
    this.visibilityHandler = null;
    this.windowMoveHandler = null;
    this.windowUpHandler = null;
    this.hitboxDownHandler = null;

    this.width = 0;
    this.height = SNOWMAN_CANVAS_HEIGHT;
    this.lastTime = 0;
    this.elapsedSec = 0;
    this.running = false;
    this.renderSnowfall = true;
    this.activePointerId = null;
    this.lastHitboxKey = '';
  }

  isRunning() {
    return this.running;
  }

  getEngine() {
    return this.engine;
  }

  onExternalSnowflakeLanded(x) {
    if (!this.running || typeof x !== 'number' || !Number.isFinite(x)) return;
    if (x < this.engine.ledgeLeft || x > this.engine.ledgeRight) return;
    this.engine.onSnowflakeLanded(x);
    if (this.shimmers.length < 14) {
      this.shimmers.push({
        x,
        y: this.engine.getSurfaceY(x) + 1,
        age: 0,
        maxAge: 0.65,
      });
    }
  }

  start({
    canvas,
    hitboxLayer,
    onHint = null,
    count = WINTER_SNOW_DEFAULT_COUNT,
    renderSnowfall = true,
    ledgeOffsetBottom = SNOWMAN_LEDGE_OFFSET_BOTTOM,
    ledgeInsetX = SNOWMAN_LEDGE_INSET_X,
    maxSnowmen = SNOWMAN_MAX_COUNT,
    responsiveMaxSnowmen = false,
  } = {}) {
    if (!canvas || typeof window === 'undefined') return;
    if (this.canvas === canvas && this.hitboxLayer === hitboxLayer && this.running) {
      this.onHint = onHint;
      return;
    }

    const preserveState = this.engine && this.engine.snowmen.length > 0 && this.canvas !== null;
    const savedSnowmen = preserveState ? this.engine.snowmen : null;
    const savedLooseBalls = preserveState ? this.engine.looseBalls : null;

    this.stop({ keepEngineState: false });

    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hitboxLayer = hitboxLayer || null;
    this.onHint = onHint;
    this.renderSnowfall = Boolean(renderSnowfall);
    if (!this.ctx) return;

    this.engine.configure({
      ledgeOffsetBottom,
      ledgeInsetX,
      maxSnowmen,
      responsiveMaxSnowmen,
    });
    this._syncDimensions();
    this.engine.resize(this.width, this.height);
    if (savedSnowmen && savedSnowmen.length > 0) {
      this.engine.snowmen = savedSnowmen;
      this.engine.looseBalls = savedLooseBalls || [];
      this.engine.resize(this.width, this.height);
    }

    this.flakes = this.renderSnowfall
      ? createWinterSnowflakes(count, this.width, this.engine.ledgeY + 6, {
          maxCrystalRadius: 6.0,
        })
      : [];
    this.shimmers = [];
    this.elapsedSec = 0;
    this.lastTime = performance.now();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this._syncDimensions();
      });
      this.resizeObserver.observe(canvas);
    }

    this._bindInteractions();
    this._syncSnowmanHitboxes(true);

    // Explicitly do NOT freeze on prefers-reduced-motion when isWinterMode === true
    // because the user already has a manual ❄️ toggle button.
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

    // Draw immediate initial frame so snow cap appears right away
    this._renderFrame(0);
    if (typeof document === 'undefined' || !document.hidden) {
      this.rafId = window.requestAnimationFrame(tick);
    }
  }

  _toCanvasCoords(clientX, clientY) {
    if (!this.canvas) return { x: 0, y: 0 };
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  _bindInteractions() {
    if (!this.hitboxLayer || typeof window === 'undefined') return;

    this.hitboxDownHandler = (e) => {
      if (!this.running) return;
      if (typeof e.button === 'number' && e.button !== 0) return;

      const target = e.target;
      const isSnowTarget =
        target &&
        typeof target.closest === 'function' &&
        (target.closest('[data-snow-ledge]') || target.closest('[data-snowman-id]'));
      if (!isSnowTarget) return;

      e.preventDefault();
      e.stopPropagation();

      this.sound.unlock();
      this.activePointerId = e.pointerId ?? 'mouse';

      const snowmanEl = target.closest('[data-snowman-id]');
      const preferredId = snowmanEl ? Number(snowmanEl.getAttribute('data-snowman-id')) : null;
      const { x, y } = this._toCanvasCoords(e.clientX, e.clientY);

      this.engine.beginPointerDown(x, y, Number.isFinite(preferredId) ? preferredId : null);
      this._flushEngineEvents();
      this.hitboxLayer?.setAttribute('data-dragging', 'true');
    };

    this.windowMoveHandler = (e) => {
      if (this.activePointerId === null) return;
      if (e.pointerId !== undefined && this.activePointerId !== 'mouse' && e.pointerId !== this.activePointerId) {
        return;
      }
      const { x, y } = this._toCanvasCoords(e.clientX, e.clientY);
      this.engine.movePointer(x, y);
      this._flushEngineEvents();
    };

    this.windowUpHandler = (e) => {
      if (this.activePointerId === null) return;
      if (e.pointerId !== undefined && this.activePointerId !== 'mouse' && e.pointerId !== this.activePointerId) {
        return;
      }
      this.activePointerId = null;
      this.hitboxLayer?.removeAttribute('data-dragging');
      this.engine.endPointer();
      this._flushEngineEvents();
      this._syncSnowmanHitboxes(true);
    };

    this.hitboxLayer.addEventListener('pointerdown', this.hitboxDownHandler, { passive: false });
    window.addEventListener('pointermove', this.windowMoveHandler, { passive: true });
    window.addEventListener('pointerup', this.windowUpHandler);
    window.addEventListener('pointercancel', this.windowUpHandler);
  }

  _unbindInteractions() {
    if (this.hitboxLayer && this.hitboxDownHandler) {
      this.hitboxLayer.removeEventListener('pointerdown', this.hitboxDownHandler);
    }
    if (typeof window !== 'undefined') {
      if (this.windowMoveHandler) {
        window.removeEventListener('pointermove', this.windowMoveHandler);
      }
      if (this.windowUpHandler) {
        window.removeEventListener('pointerup', this.windowUpHandler);
        window.removeEventListener('pointercancel', this.windowUpHandler);
      }
    }
    this.hitboxDownHandler = null;
    this.windowMoveHandler = null;
    this.windowUpHandler = null;
    this.activePointerId = null;
  }

  _flushEngineEvents() {
    const events = this.engine.drainEvents();
    for (const ev of events) {
      if (ev.type === 'sound') {
        this.sound.play(ev.cue);
      } else if (ev.type === 'hint' && typeof this.onHint === 'function') {
        this.onHint(ev.text, ev.reason);
      }
    }
  }

  /**
   * Synchronizes lightweight invisible pointer-events-auto hitbox divs ONLY over each
   * built snowman standing on the ledge (so empty space above the composer remains 100%
   * pointer-events-none and never blocks Welcome Hub prompt cards or message scrolling).
   */
  _syncSnowmanHitboxes(force = false) {
    if (!this.hitboxLayer) return;
    const key = this.engine.snowmen
      .map((s) => `${s.id}:${s.level}:${Math.round(s.x)}`)
      .join('|');
    if (!force && key === this.lastHitboxKey) return;
    this.lastHitboxKey = key;

    const existing = this.hitboxLayer.querySelectorAll('[data-snowman-id]');
    existing.forEach((node) => node.remove());

    for (const s of this.engine.snowmen) {
      const groundY = this.engine.getSurfaceY(s.x);
      const geom = getSnowmanGeometry(s, groundY);
      const boxW = Math.max(32, Math.round(geom.baseR * 2.6));
      const boxH = Math.max(40, Math.round(geom.hitHeight + 6));
      // Canvas sits with left: -20px relative to #ai-composer-shell; hitboxLayer aligns identically with canvas
      const leftPx = Math.round(s.x - boxW * 0.5);
      const topPx = Math.round(geom.topY - 6);

      const el = document.createElement('div');
      el.setAttribute('data-snowman-id', String(s.id));
      el.setAttribute('data-snowman-level', String(s.level));
      el.setAttribute('role', 'button');
      el.setAttribute(
        'aria-label',
        s.level >= 3
          ? 'Scarf snowman — press and hold to throw a snowball'
          : 'Snowman — press and hold to throw a snowball, or roll a 3rd ball onto it for a scarf'
      );
      el.title = 'Hold to throw snowball';
      el.className = 'winter-snowman-hitbox';
      el.style.left = `${leftPx}px`;
      el.style.top = `${topPx}px`;
      el.style.width = `${boxW}px`;
      el.style.height = `${boxH}px`;
      this.hitboxLayer.appendChild(el);
    }
  }

  _syncDimensions() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(220, Math.round(rect.width || this.canvas.offsetWidth || 620));
    const cssH = Math.max(88, Math.round(rect.height || SNOWMAN_CANVAS_HEIGHT));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (cssW !== this.width || cssH !== this.height) {
      const prevW = this.width || cssW;
      const prevH = this.height || cssH;
      this.width = cssW;
      this.height = cssH;
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      this.engine.resize(cssW, cssH);

      if (this.flakes.length > 0 && prevW > 0 && prevH > 0) {
        const scaleX = cssW / prevW;
        const scaleY = cssH / prevH;
        for (let i = 0; i < this.flakes.length; i += 1) {
          this.flakes[i].baseX = Math.max(12, Math.min(cssW - 12, this.flakes[i].baseX * scaleX));
          this.flakes[i].y = Math.max(-4, Math.min(this.engine.ledgeY, this.flakes[i].y * scaleY));
        }
      }
      this._syncSnowmanHitboxes(true);
    }
  }

  _renderFrame(dtSec) {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const isDark = document.documentElement.classList.contains('dark');
    const snowFallHeight = this.engine.ledgeY + 6;

    if (dtSec > 0) {
      this.engine.step(dtSec);
      this._flushEngineEvents();
      this._syncSnowmanHitboxes(false);
    }

    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Existing 3-layer gentle downward snowfall (skipped when an external card canvas renders snowfall)
    if (this.renderSnowfall) {
    for (let i = 0; i < this.flakes.length; i += 1) {
      const flake = this.flakes[i];
      if (dtSec > 0) {
        const res = stepWinterSnowflake(flake, dtSec, this.width, snowFallHeight, this.elapsedSec);
        if (res.landed) {
          this.engine.onSnowflakeLanded(res.landX);
          if (this.shimmers.length < 12) {
            this.shimmers.push({
              x: res.landX,
              y: this.engine.getSurfaceY(res.landX) + 1,
              age: 0,
              maxAge: 0.65,
            });
          }
        }
      }

      const alpha = computeSnowflakeAlpha(flake, snowFallHeight, this.elapsedSec);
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
        } else {
          ctx.globalAlpha = flake.layer === 1 ? alpha * 0.68 : alpha * 0.8;
          ctx.fillStyle = flake.layer === 1 ? '#7DD3FC' : '#38BDF8';
        }
        ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    }

    // 2. Dynamic shaded snow cap heightmap along the top rim of the composer pill
    drawDynamicSnowCap(ctx, this.engine, isDark);

    // 3. Subtle icy sparkle glints where flakes settle onto the snow cap
    for (let i = this.shimmers.length - 1; i >= 0; i -= 1) {
      const s = this.shimmers[i];
      s.age += dtSec;
      if (s.age >= s.maxAge) {
        this.shimmers.splice(i, 1);
        continue;
      }
      const life = Math.sin((s.age / s.maxAge) * Math.PI);
      ctx.save();
      ctx.globalAlpha = life * (isDark ? 0.72 : 0.52);
      ctx.fillStyle = isDark ? '#FFFFFF' : '#7DD3FC';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Built Level 2 & Level 3 Scarf Snowmen standing on the snow ledge
    for (const s of this.engine.snowmen) {
      drawSnowman(ctx, s, this.engine, isDark);
    }

    // 5. Dotted parabolic throw preview arc while charging a snowman throw
    drawThrowArcPreview(ctx, this.engine, isDark);

    // 6. Settled / dropping loose snowballs
    for (const b of this.engine.looseBalls) {
      drawShadedSnowSphere(ctx, b.x, b.y, b.r, isDark);
    }

    // 7. Actively rolled snowball under user drag
    if (this.engine.rollingBall) {
      const rb = this.engine.rollingBall;
      drawShadedSnowSphere(ctx, rb.x, rb.y, rb.r, isDark);
    }

    // 8. Flying thrown snowballs with soft puff trail
    for (const tb of this.engine.thrownBalls) {
      for (let tIdx = 0; tIdx < tb.trail.length; tIdx += 1) {
        const pt = tb.trail[tIdx];
        const frac = (tIdx + 1) / (tb.trail.length + 1);
        ctx.save();
        ctx.globalAlpha = frac * (isDark ? 0.42 : 0.35);
        ctx.fillStyle = isDark ? '#E0F2FE' : '#7DD3FC';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, tb.r * frac * 0.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      drawShadedSnowSphere(ctx, tb.x, tb.y, tb.r, isDark);
    }

    // 9. Crisp snow-spray particles (rolling, stacking, scarf knockoff, knockout bursts)
    for (const p of this.engine.spray) {
      const life = Math.max(0, 1 - p.age / p.maxAge);
      ctx.save();
      ctx.globalAlpha = life * (isDark ? 0.92 : 0.85);
      ctx.fillStyle = p.color === '#FFFFFF' && !isDark ? '#E0F2FE' : p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.45 + 0.55 * life), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  stop({ keepEngineState = false } = {}) {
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
        // Ignore disconnect errors
      }
      this.resizeObserver = null;
    }
    this._unbindInteractions();
    if (this.hitboxLayer) {
      this.hitboxLayer.querySelectorAll('[data-snowman-id]').forEach((node) => node.remove());
      this.hitboxLayer.removeAttribute('data-dragging');
    }
    if (this.ctx && this.canvas) {
      try {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      } catch {
        // Ignore clear errors
      }
    }
    if (!keepEngineState) {
      this.engine.reset();
    }
    this.canvas = null;
    this.ctx = null;
    this.hitboxLayer = null;
    this.onHint = null;
    this.flakes = [];
    this.shimmers = [];
    this.width = 0;
    this.lastHitboxKey = '';
  }
}
