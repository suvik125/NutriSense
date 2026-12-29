// High-DPI Pure HTML5 2D Canvas Poster Engine for Weekly NutriCard Studio.
// Renders crisp 1080×1920 (9:16 Story) and 1080×1350 (4:5 Post) PNG posters
// with ZERO html2canvas dependency, real ISO scannable QR code, and auto-cropped circular brand logo.

import {
  NUTRISENSE_DISPLAY_HOST,
  NUTRISENSE_LOGO_FALLBACK_SRC,
  NUTRISENSE_LOGO_PRIMARY_SRC,
  NUTRISENSE_PUBLIC_URL,
  generateQrMatrix,
} from './weeklyStatsEngine.js';

export const CARD_FORMATS = {
  story: {
    id: 'story',
    label: 'Story (9:16)',
    shortLabel: '9:16 Story',
    width: 1080,
    height: 1920,
    resolutionLabel: '1080 × 1920',
  },
  post: {
    id: 'post',
    label: 'Post (4:5)',
    shortLabel: '4:5 Post',
    width: 1080,
    height: 1350,
    resolutionLabel: '1080 × 1350',
  },
};

export const CARD_THEMES = {
  obsidian: {
    id: 'obsidian',
    name: 'Obsidian Neon',
    tagline: 'Signature lime & cyan aurora',
    swatchBg: 'linear-gradient(135deg, #070B10 0%, #0E1722 52%, #132512 100%)',
    swatchAccentA: '#B8FF2C',
    swatchAccentB: '#22D3EE',
    bgStops: [
      [0, '#070B10'],
      [0.48, '#0B111B'],
      [1, '#05080D'],
    ],
    auroraA: 'rgba(184, 255, 44, 0.16)',
    auroraB: 'rgba(56, 189, 248, 0.18)',
    auroraC: 'rgba(34, 211, 238, 0.11)',
    ringStart: '#B8FF2C',
    ringMid: '#34D399',
    ringEnd: '#22D3EE',
    ringGlow: 'rgba(184, 255, 44, 0.36)',
    accentPrimary: '#B8FF2C',
    accentSecondary: '#38BDF8',
    accentSoft: 'rgba(184, 255, 44, 0.14)',
    accentBorder: 'rgba(184, 255, 44, 0.42)',
    pillText: '#E2FF9E',
    glassFill: 'rgba(255, 255, 255, 0.046)',
    glassBorder: 'rgba(255, 255, 255, 0.125)',
    glassHighlight: 'rgba(255, 255, 255, 0.08)',
    urlColor: '#B8FF2C',
    rankOneBg: '#B8FF2C',
    rankOneText: '#070B10',
  },
  aqua: {
    id: 'aqua',
    name: 'Aqua Depth',
    tagline: 'Luminous emerald-teal caustics',
    swatchBg: 'linear-gradient(135deg, #03121A 0%, #072936 55%, #0D3D47 100%)',
    swatchAccentA: '#22D3EE',
    swatchAccentB: '#34D399',
    bgStops: [
      [0, '#041219'],
      [0.5, '#07222D'],
      [1, '#030E15'],
    ],
    auroraA: 'rgba(34, 211, 238, 0.22)',
    auroraB: 'rgba(16, 185, 129, 0.18)',
    auroraC: 'rgba(56, 189, 248, 0.15)',
    ringStart: '#34D399',
    ringMid: '#22D3EE',
    ringEnd: '#67E8F9',
    ringGlow: 'rgba(34, 211, 238, 0.40)',
    accentPrimary: '#22D3EE',
    accentSecondary: '#34D399',
    accentSoft: 'rgba(34, 211, 238, 0.15)',
    accentBorder: 'rgba(34, 211, 238, 0.46)',
    pillText: '#A5F3FC',
    glassFill: 'rgba(186, 246, 255, 0.05)',
    glassBorder: 'rgba(103, 232, 249, 0.17)',
    glassHighlight: 'rgba(165, 243, 252, 0.10)',
    urlColor: '#67E8F9',
    rankOneBg: '#22D3EE',
    rankOneText: '#041219',
  },
  frost: {
    id: 'frost',
    name: 'Winter Frost',
    tagline: 'Midnight slate & frost crystals',
    swatchBg: 'linear-gradient(135deg, #0A1320 0%, #13233A 55%, #1D3554 100%)',
    swatchAccentA: '#BAE6FD',
    swatchAccentB: '#A7F3D0',
    bgStops: [
      [0, '#091220'],
      [0.5, '#101F34'],
      [1, '#070E19'],
    ],
    auroraA: 'rgba(186, 230, 253, 0.19)',
    auroraB: 'rgba(125, 211, 252, 0.17)',
    auroraC: 'rgba(167, 243, 208, 0.12)',
    ringStart: '#E0F2FE',
    ringMid: '#7DD3FC',
    ringEnd: '#A7F3D0',
    ringGlow: 'rgba(186, 230, 253, 0.36)',
    accentPrimary: '#BAE6FD',
    accentSecondary: '#A7F3D0',
    accentSoft: 'rgba(186, 230, 253, 0.14)',
    accentBorder: 'rgba(186, 230, 253, 0.42)',
    pillText: '#E0F2FE',
    glassFill: 'rgba(224, 242, 254, 0.055)',
    glassBorder: 'rgba(224, 242, 254, 0.18)',
    glassHighlight: 'rgba(240, 249, 255, 0.11)',
    urlColor: '#BAE6FD',
    rankOneBg: '#E0F2FE',
    rankOneText: '#091220',
  },
};

const FONT_DISPLAY = '"Outfit", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_BODY = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

let cachedLogoAssetPromise = null;
let cachedGrainPatternCanvas = null;
let cachedQrMatrix = null;

function getCachedQrMatrix() {
  if (!cachedQrMatrix) {
    cachedQrMatrix = generateQrMatrix(NUTRISENSE_PUBLIC_URL, 'M');
  }
  return cachedQrMatrix;
}

function loadImageWithCors(src) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('Image API unavailable'));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err || new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

/**
 * Measures the exact tight bounding square of the circular NutriSense emblem inside a padded square PNG
 * so the neon outer ring fills 100% of our circular clipped badge with zero wasted black margin.
 */
function measureTightCircularCrop(img) {
  const natW = img.naturalWidth || img.width || 0;
  const natH = img.naturalHeight || img.height || 0;
  if (!natW || !natH || typeof document === 'undefined') {
    return { sx: 0, sy: 0, sw: natW, sh: natH };
  }
  try {
    const probeSize = 256;
    const probe = document.createElement('canvas');
    probe.width = probeSize;
    probe.height = probeSize;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    if (!pctx) return { sx: 0, sy: 0, sw: natW, sh: natH };

    pctx.drawImage(img, 0, 0, probeSize, probeSize);
    const { data } = pctx.getImageData(0, 0, probeSize, probeSize);

    let minX = probeSize;
    let minY = probeSize;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < probeSize; y += 1) {
      for (let x = 0; x < probeSize; x += 1) {
        const i = (y * probeSize + x) * 4;
        const a = data[i + 3];
        if (a < 24) continue;
        const lum = data[i] + data[i + 1] + data[i + 2];
        if (lum > 34) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      return { sx: 0, sy: 0, sw: natW, sh: natH };
    }

    const boxW = maxX - minX + 1;
    const boxH = maxY - minY + 1;
    const side = Math.min(probeSize, Math.max(boxW, boxH) + 2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const left = Math.max(0, Math.min(probeSize - side, cx - side / 2));
    const top = Math.max(0, Math.min(probeSize - side, cy - side / 2));

    const scaleX = natW / probeSize;
    const scaleY = natH / probeSize;
    return {
      sx: left * scaleX,
      sy: top * scaleY,
      sw: side * scaleX,
      sh: side * scaleY,
    };
  } catch {
    return { sx: 0, sy: 0, sw: natW, sh: natH };
  }
}

export function preloadBrandLogo() {
  if (cachedLogoAssetPromise) return cachedLogoAssetPromise;
  cachedLogoAssetPromise = (async () => {
    const candidates = [NUTRISENSE_LOGO_PRIMARY_SRC, NUTRISENSE_LOGO_FALLBACK_SRC];
    for (const src of candidates) {
      try {
        const img = await loadImageWithCors(src);
        const crop = measureTightCircularCrop(img);
        return { img, crop, src };
      } catch {
        // Try next candidate
      }
    }
    return null;
  })();
  return cachedLogoAssetPromise;
}

function getGrainPatternCanvas() {
  if (cachedGrainPatternCanvas || typeof document === 'undefined') {
    return cachedGrainPatternCanvas;
  }
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const gctx = tile.getContext('2d');
  if (!gctx) return null;

  const imgData = gctx.createImageData(160, 160);
  const d = imgData.data;
  // Deterministic lightweight PRNG so grain looks crisp and consistent across re-renders
  let seed = 133791;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 0xff;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 9; // ~3.5% raw alpha -> subtle ~2% perceived monochrome film grain
  }
  gctx.putImageData(imgData, 0, 0);
  cachedGrainPatternCanvas = tile;
  return tile;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateTextToWidth(ctx, text, maxWidth) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let lo = 0;
  let hi = raw.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${raw.slice(0, mid).trimEnd()}…`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return `${raw.slice(0, Math.max(1, lo)).trimEnd()}…`;
}

function drawBackdrop(ctx, width, height, theme) {
  // Base vertical gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, height);
  theme.bgStops.forEach(([stop, color]) => baseGrad.addColorStop(stop, color));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  // Sweeping soft radial aurora glows
  const drawRadialGlow = (cx, cy, r, color) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, color);
    g.addColorStop(0.55, color.replace(/[\d.]+\)$/, '0.05)'));
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  };

  drawRadialGlow(width * 0.86, height * 0.11, width * 0.68, theme.auroraA);
  drawRadialGlow(width * 0.14, height * 0.36, width * 0.65, theme.auroraB);
  drawRadialGlow(width * 0.78, height * 0.84, width * 0.62, theme.auroraC);

  // Theme-specific atmospheric accents
  if (theme.id === 'aqua') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      const baseY = height * (0.14 + i * 0.22);
      ctx.moveTo(-40, baseY);
      ctx.bezierCurveTo(
        width * 0.28,
        baseY - 70 - i * 12,
        width * 0.66,
        baseY + 85 + i * 10,
        width + 40,
        baseY - 30
      );
      ctx.lineWidth = i === 1 ? 3.5 : 2;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(103, 232, 249, 0.12)' : 'rgba(52, 211, 153, 0.10)';
      ctx.stroke();
    }
    // Subtle translucent underwater shimmer ellipses
    const glints = [
      [0.2, 0.19, 130, 26, -0.25],
      [0.78, 0.28, 160, 24, 0.2],
      [0.32, 0.68, 150, 22, -0.18],
      [0.82, 0.74, 120, 20, 0.22],
    ];
    for (const [rx, ry, a, b, rot] of glints) {
      ctx.save();
      ctx.translate(width * rx, height * ry);
      ctx.rotate(rot);
      const eg = ctx.createRadialGradient(0, 0, 2, 0, 0, a);
      eg.addColorStop(0, 'rgba(165, 243, 252, 0.11)');
      eg.addColorStop(1, 'rgba(165, 243, 252, 0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.ellipse(0, 0, a, b, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  } else if (theme.id === 'frost') {
    ctx.save();
    // Delicate geometric 6-point frost crystals & bokeh snow sparkles
    const crystals = [
      [118, 196, 16, 0.34],
      [958, 224, 20, 0.36],
      [918, 468, 12, 0.24],
      [132, 520, 11, 0.22],
      [964, height - 340, 14, 0.22],
      [96, height - 290, 12, 0.2],
    ];
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
    ctx.lineCap = 'round';
    for (const [cx, cy, r, alpha] of crystals) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 6; k += 1) {
        const ang = (k * Math.PI) / 3;
        const ex = Math.cos(ang) * r;
        const ey = Math.sin(ang) * r;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        // Tiny side branches
        const bx = Math.cos(ang) * r * 0.62;
        const by = Math.sin(ang) * r * 0.62;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(ang + 0.65) * r * 0.26, by + Math.sin(ang + 0.65) * r * 0.26);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(ang - 0.65) * r * 0.26, by + Math.sin(ang - 0.65) * r * 0.26);
        ctx.stroke();
      }
      ctx.restore();
    }
    const snowDots = [
      [186, 98, 3.2, 0.38],
      [340, 142, 2.2, 0.26],
      [780, 118, 2.8, 0.32],
      [882, 168, 4.0, 0.28],
      [210, 310, 2.4, 0.22],
      [836, 350, 2.6, 0.24],
      [154, height * 0.58, 2.5, 0.2],
      [940, height * 0.62, 3.0, 0.2],
    ];
    for (const [sx, sy, sr, sa] of snowDots) {
      ctx.fillStyle = `rgba(224, 242, 254, ${sa})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle architectural fine dot grid in upper corners for editorial craft
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
  for (let gx = 48; gx < width; gx += 44) {
    for (let gy = 48; gy < 280; gy += 44) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }
  ctx.restore();

  // Subtle 2% procedural film grain overlay for tactile poster realism
  const grainTile = getGrainPatternCanvas();
  if (grainTile) {
    const pattern = ctx.createPattern(grainTile, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  // Subtle inner poster frame hairline
  ctx.save();
  roundRectPath(ctx, 20, 20, width - 40, height - 40, 44);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function drawCircularBrandLogo(ctx, cx, cy, diameter, logoAsset, theme) {
  const radius = diameter / 2;

  // Soft outer luminous halo
  ctx.save();
  const halo = ctx.createRadialGradient(cx, cy, radius * 0.85, cx, cy, radius * 1.48);
  halo.addColorStop(0, theme.ringGlow);
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Dark obsidian base circle + circular clip
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = '#05080D';
  ctx.fill();
  ctx.clip();

  if (logoAsset?.img) {
    const { sx, sy, sw, sh } = logoAsset.crop;
    // Slight 2% zoom inside clip to completely eliminate any dark hairline fringe
    const bleed = radius * 0.03;
    ctx.drawImage(
      logoAsset.img,
      sx,
      sy,
      sw,
      sh,
      cx - radius - bleed,
      cy - radius - bleed,
      diameter + bleed * 2,
      diameter + bleed * 2
    );
  } else {
    // Clean vector fallback badge ONLY if logo asset fails to load
    const bgGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    bgGrad.addColorStop(0, '#0B1712');
    bgGrad.addColorStop(1, '#081822');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(cx - radius, cy - radius, diameter, diameter);

    // 4-point glowing cyan star center
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    const s = radius * 0.48;
    ctx.moveTo(cx, cy - s);
    ctx.quadraticCurveTo(cx + s * 0.16, cy - s * 0.16, cx + s, cy);
    ctx.quadraticCurveTo(cx + s * 0.16, cy + s * 0.16, cx, cy + s);
    ctx.quadraticCurveTo(cx - s * 0.16, cy + s * 0.16, cx - s, cy);
    ctx.quadraticCurveTo(cx - s * 0.16, cy - s * 0.16, cx, cy - s);
    ctx.fill();
  }
  ctx.restore();

  // Crisp glowing lime-to-cyan outer rim
  ctx.save();
  const rimGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  rimGrad.addColorStop(0, '#B8FF2C');
  rimGrad.addColorStop(0.55, '#34D399');
  rimGrad.addColorStop(1, '#22D3EE');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = Math.max(2, diameter * 0.032);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawGlassCard(ctx, x, y, w, h, radius, theme) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = theme.glassFill;
  ctx.fill();

  // Subtle top specular inner sheen
  const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.55);
  sheen.addColorStop(0, theme.glassHighlight);
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fill();

  // Crisp 1.5px top-lit glass border
  const borderGrad = ctx.createLinearGradient(x, y, x, y + h);
  borderGrad.addColorStop(0, 'rgba(255, 255, 255, 0.20)');
  borderGrad.addColorStop(0.45, theme.glassBorder);
  borderGrad.addColorStop(1, 'rgba(255, 255, 255, 0.05)');
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function drawBentoIcon(ctx, type, cx, cy, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'calories') {
    // Flame / energy silhouette
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.bezierCurveTo(6, -6, 10, -1, 10, 4.5);
    ctx.arc(0, 4.5, 10, 0, Math.PI, false);
    ctx.bezierCurveTo(-10, -1, -5, -7, 0, -12);
    ctx.stroke();
  } else if (type === 'streak') {
    // Lightning bolt / active streak icon
    ctx.beginPath();
    ctx.moveTo(2, -13);
    ctx.lineTo(-8, 1);
    ctx.lineTo(-1, 1);
    ctx.lineTo(-3, 13);
    ctx.lineTo(8, -1);
    ctx.lineTo(1, -1);
    ctx.closePath();
    ctx.stroke();
  } else if (type === 'hydration') {
    // Water droplet
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.bezierCurveTo(7, -3, 10, 2, 10, 6);
    ctx.arc(0, 6, 10, 0, Math.PI, false);
    ctx.bezierCurveTo(-10, 2, -7, -3, 0, -12);
    ctx.stroke();
  } else {
    // Protein / strength hex spark
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(11, 0);
    ctx.moveTo(-8, -7);
    ctx.lineTo(-8, 7);
    ctx.moveTo(8, -7);
    ctx.lineTo(8, 7);
    ctx.moveTo(-12, -4);
    ctx.lineTo(-12, 4);
    ctx.moveTo(12, -4);
    ctx.lineTo(12, 4);
    ctx.stroke();
  }
  ctx.restore();
}

function drawNutriScoreRing(ctx, cx, cy, radius, strokeWidth, score, theme) {
  const safeScore = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + (Math.PI * 2 * safeScore) / 100;

  // Ambient halo behind ring
  ctx.save();
  const ringHalo = ctx.createRadialGradient(cx, cy, radius * 0.55, cx, cy, radius * 1.42);
  ringHalo.addColorStop(0, theme.ringGlow.replace(/[\d.]+\)$/, '0.16)'));
  ringHalo.addColorStop(0.65, theme.ringGlow.replace(/[\d.]+\)$/, '0.07)'));
  ringHalo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ringHalo;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Subtle watch-dial outer tick ring
  ctx.save();
  const tickR1 = radius + strokeWidth * 0.78;
  const tickR2 = tickR1 + 7;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 48; i += 1) {
    const a = (i / 48) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * tickR1, cy + Math.sin(a) * tickR1);
    ctx.lineTo(cx + Math.cos(a) * tickR2, cy + Math.sin(a) * tickR2);
    ctx.stroke();
  }
  ctx.restore();

  // Inner frosted disc
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.beginPath();
  ctx.arc(cx, cy, radius - strokeWidth * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Base track
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = strokeWidth;
  ctx.stroke();
  ctx.restore();

  // Luminous gradient arc
  if (safeScore > 0) {
    ctx.save();
    const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    grad.addColorStop(0, theme.ringStart);
    grad.addColorStop(0.55, theme.ringMid);
    grad.addColorStop(1, theme.ringEnd);

    ctx.shadowColor = theme.ringGlow;
    ctx.shadowBlur = 24;
    ctx.strokeStyle = grad;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle, false);
    ctx.stroke();

    // Bright specular cap highlight at end of arc
    const tipX = cx + Math.cos(endAngle) * radius;
    const tipY = cy + Math.sin(endAngle) * radius;
    ctx.shadowBlur = 14;
    ctx.shadowColor = '#FFFFFF';
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(tipX, tipY, strokeWidth * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Center score typography
  const isCompact = radius < 120;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = `700 ${isCompact ? 74 : 104}px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(String(safeScore), cx, cy - (isCompact ? 12 : 16));

  ctx.font = `600 ${isCompact ? 20 : 25}px ${FONT_MONO}`;
  ctx.fillStyle = 'rgba(226, 232, 240, 0.64)';
  ctx.fillText('/ 100', cx, cy + (isCompact ? 34 : 48));

  ctx.font = `700 ${isCompact ? 13 : 16}px ${FONT_BODY}`;
  ctx.fillStyle = theme.accentPrimary;
  drawTrackedText(ctx, 'NUTRISCORE', cx, cy + (isCompact ? 58 : 78), 3.2, 'center');
  ctx.restore();
}

function drawTrackedText(ctx, text, x, y, letterSpacing = 2, align = 'left') {
  const chars = Array.from(String(text || ''));
  if (chars.length === 0) return 0;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((sum, w) => sum + w, 0) + letterSpacing * Math.max(0, chars.length - 1);

  let cursorX = x;
  if (align === 'center') cursorX = x - totalWidth / 2;
  else if (align === 'right') cursorX = x - totalWidth;

  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, cursorX, y);
    cursorX += widths[idx] + letterSpacing;
  });
  ctx.textAlign = prevAlign;
  return totalWidth;
}

function drawPersonaPill(ctx, xCenter, yTop, title, theme, { align = 'center', fontSize = 23 } = {}) {
  const label = `✦  ${String(title || 'BALANCED EXPLORER').toUpperCase()}`;
  ctx.save();
  ctx.font = `700 ${fontSize}px ${FONT_BODY}`;
  const textW = ctx.measureText(label).width + label.length * 1.6;
  const padX = 34;
  const pillW = Math.min(860, textW + padX * 2);
  const pillH = fontSize + 30;
  const pillX = align === 'left' ? xCenter : xCenter - pillW / 2;

  // Soft outer glow
  ctx.shadowColor = theme.ringGlow;
  ctx.shadowBlur = 18;
  roundRectPath(ctx, pillX, yTop, pillW, pillH, pillH / 2);
  const bg = ctx.createLinearGradient(pillX, yTop, pillX + pillW, yTop + pillH);
  bg.addColorStop(0, theme.accentSoft);
  bg.addColorStop(1, 'rgba(34, 211, 238, 0.14)');
  ctx.fillStyle = bg;
  ctx.fill();

  // Gradient pill stroke
  ctx.shadowBlur = 0;
  const strokeGrad = ctx.createLinearGradient(pillX, yTop, pillX + pillW, yTop);
  strokeGrad.addColorStop(0, theme.ringStart);
  strokeGrad.addColorStop(1, theme.ringEnd);
  ctx.strokeStyle = strokeGrad;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Text
  ctx.fillStyle = theme.pillText;
  ctx.textBaseline = 'middle';
  drawTrackedText(ctx, label, pillX + pillW / 2, yTop + pillH / 2 + 1, 1.6, 'center');
  ctx.restore();
  return { width: pillW, height: pillH };
}

function drawBentoGrid(ctx, x, y, totalW, cardH, gap, stats, { hideExactNumbers, theme }) {
  const cardW = (totalW - gap) / 2;
  const items = [
    { key: 'calories', data: stats.bento.calories, accent: theme.accentPrimary },
    { key: 'streak', data: stats.bento.streak, accent: '#FB923C' },
    { key: 'hydration', data: stats.bento.hydration, accent: '#38BDF8' },
    { key: 'protein', data: stats.bento.protein, accent: '#34D399' },
  ];

  const isCompact = cardH < 165;
  const padX = isCompact ? 26 : 30;
  const padY = isCompact ? 22 : 26;

  items.forEach((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cx = x + col * (cardW + gap);
    const cy = y + row * (cardH + gap);

    drawGlassCard(ctx, cx, cy, cardW, cardH, isCompact ? 26 : 30, theme);

    // Top-left category label
    ctx.save();
    ctx.font = `700 ${isCompact ? 15 : 17}px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.textBaseline = 'top';
    drawTrackedText(ctx, item.data.label, cx + padX, cy + padY + 4, 1.8, 'left');

    // Top-right soft icon badge
    const badgeR = isCompact ? 20 : 23;
    const bx = cx + cardW - padX - badgeR;
    const by = cy + padY + badgeR - 2;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    drawBentoIcon(ctx, item.key, bx, by, item.accent);

    // Oversized primary numeral / privacy badge
    const mainText = hideExactNumbers ? item.data.privacyValue : item.data.value;
    const subText = hideExactNumbers ? item.data.privacySubvalue : item.data.subvalue;

    const mainFontSize = isCompact
      ? mainText.length > 13
        ? 31
        : 38
      : mainText.length > 13
        ? 38
        : 48;
    ctx.font = `700 ${mainFontSize}px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'alphabetic';
    const fittedMain = truncateTextToWidth(ctx, mainText, cardW - padX * 2);
    ctx.fillText(fittedMain, cx + padX, cy + cardH - (isCompact ? 46 : 56));

    // Accent subvalue line
    ctx.font = `600 ${isCompact ? 17 : 20}px ${FONT_BODY}`;
    ctx.fillStyle = item.accent;
    const fittedSub = truncateTextToWidth(ctx, subText, cardW - padX * 2);
    ctx.fillText(fittedSub, cx + padX, cy + cardH - (isCompact ? 20 : 24));
    ctx.restore();
  });
}

function drawTopDishesPanel(ctx, x, y, w, h, stats, { hideExactNumbers, theme }) {
  drawGlassCard(ctx, x, y, w, h, 32, theme);

  const isCompact = h < 310;
  const padX = isCompact ? 28 : 34;
  const headerY = y + (isCompact ? 26 : 30);

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isCompact ? 16 : 18}px ${FONT_BODY}`;
  ctx.fillStyle = theme.accentPrimary;
  drawTrackedText(ctx, 'TOP FUEL THIS WEEK', x + padX, headerY + 8, 2.4, 'left');

  ctx.font = `600 ${isCompact ? 16 : 18}px ${FONT_BODY}`;
  ctx.fillStyle = 'rgba(203, 213, 225, 0.56)';
  ctx.textAlign = 'right';
  ctx.fillText(stats.topDishesSource || 'Most logged', x + w - padX, headerY + 8);
  ctx.textAlign = 'left';

  const dishes = (stats.topDishes || []).slice(0, 3);
  const listTop = y + (isCompact ? 68 : 80);
  const rowH = (h - (listTop - y) - 18) / 3;

  dishes.forEach((dish, idx) => {
    const ry = listTop + idx * rowH;
    const midY = ry + rowH / 2;

    // Hairline separator between rows
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + padX, ry);
      ctx.lineTo(x + w - padX, ry);
      ctx.stroke();
    }

    // Rank pill (01, 02, 03)
    const badgeW = isCompact ? 48 : 54;
    const badgeH = isCompact ? 38 : 44;
    const badgeX = x + padX;
    const badgeY = midY - badgeH / 2;

    roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 13);
    if (idx === 0) {
      ctx.fillStyle = theme.rankOneBg;
      ctx.fill();
      ctx.fillStyle = theme.rankOneText;
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.075)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
    }
    ctx.font = `700 ${isCompact ? 18 : 20}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(`0${idx + 1}`, badgeX + badgeW / 2, midY + 1);

    // Right macro / tag label
    const rightTag = hideExactNumbers
      ? idx === 0
        ? 'Top Pick'
        : dish.sourceLabel || 'Weekly Staple'
      : `${Math.round(Number(dish.calories) || 0)} kcal · ${Math.round(Number(dish.proteinG) || 0)}g P`;

    ctx.font = `600 ${isCompact ? 18 : 20}px ${FONT_MONO}`;
    const rightW = ctx.measureText(rightTag).width;
    ctx.fillStyle = idx === 0 ? theme.accentPrimary : 'rgba(203, 213, 225, 0.72)';
    ctx.textAlign = 'right';
    ctx.fillText(rightTag, x + w - padX, midY + 1);

    // Dish name (intelligently truncated to never collide with right tag)
    const nameX = badgeX + badgeW + 22;
    const availableNameW = Math.max(180, w - padX * 2 - badgeW - 22 - rightW - 24);
    ctx.font = `700 ${isCompact ? 23 : 26}px ${FONT_BODY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    const fittedDish = truncateTextToWidth(ctx, dish.name, availableNameW);
    ctx.fillText(fittedDish, nameX, midY + 1);
  });

  ctx.restore();
}

function drawCoachHighlightStrip(ctx, x, y, w, h, highlightText, theme) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 24);
  const grad = ctx.createLinearGradient(x, y, x + w, y);
  grad.addColorStop(0, theme.accentSoft);
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.035)');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = theme.accentBorder;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 4-point sparkle mark on left
  const sx = x + 36;
  const sy = y + h / 2;
  ctx.fillStyle = theme.accentPrimary;
  ctx.beginPath();
  const s = 12;
  ctx.moveTo(sx, sy - s);
  ctx.quadraticCurveTo(sx + 2, sy - 2, sx + s, sy);
  ctx.quadraticCurveTo(sx + 2, sy + 2, sx, sy + s);
  ctx.quadraticCurveTo(sx - 2, sy + 2, sx - s, sy);
  ctx.quadraticCurveTo(sx - 2, sy - 2, sx, sy - s);
  ctx.fill();

  // Coach insight copy
  ctx.font = `600 22px ${FONT_BODY}`;
  ctx.fillStyle = '#F8FAFC';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const text = truncateTextToWidth(ctx, `“${highlightText}”`, w - 92);
  ctx.fillText(text, x + 64, sy + 1);
  ctx.restore();
}

/**
 * Draws the 100% real scannable QR matrix inside a high-contrast white quiet-zone container.
 * Uses sharp modules on the 3 finder zones and subtle crisp rounded-square modules on data cells
 * so smartphone cameras lock on instantaneously from Instagram/Facebook Stories.
 */
function drawScannableQrBox(ctx, x, y, boxSize, qrMatrix, theme) {
  const quietZone = Math.max(14, Math.round(boxSize * 0.09));
  const innerSize = boxSize - quietZone * 2;
  const count = qrMatrix.size;
  const cell = innerSize / count;
  const startX = x + quietZone;
  const startY = y + quietZone;

  ctx.save();
  // Crisp floating shadow + pure white high-contrast quiet-zone frame
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRectPath(ctx, x, y, boxSize, boxSize, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Subtle rim around white container
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Draw real QR modules in deep high-contrast obsidian (#070B10)
  ctx.fillStyle = '#070B10';
  const isFinderCell = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= count - 7) || (r >= count - 7 && c < 7);

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (!qrMatrix.modules[r][c]) continue;
      const mx = startX + c * cell;
      const my = startY + r * cell;
      if (isFinderCell(r, c)) {
        // Exact crisp rectangles on finder patterns for maximum camera detection speed
        ctx.fillRect(mx - 0.15, my - 0.15, cell + 0.3, cell + 0.3);
      } else {
        const pad = cell * 0.04;
        const size = cell - pad * 2;
        roundRectPath(ctx, mx + pad, my + pad, size, size, Math.min(1.8, size * 0.24));
        ctx.fill();
      }
    }
  }

  // "SCAN ME" micro-label below the QR frame
  ctx.font = `700 15px ${FONT_MONO}`;
  ctx.fillStyle = theme.accentPrimary;
  ctx.textBaseline = 'top';
  drawTrackedText(ctx, 'SCAN ME', x + boxSize / 2, y + boxSize + 12, 3.4, 'center');
  ctx.restore();
}

function drawMarketingFooter(ctx, x, y, w, { logoAsset, showQrCode, theme, compact = false }) {
  // Hairline luminous gradient divider
  ctx.save();
  const divGrad = ctx.createLinearGradient(x, y, x + w, y);
  divGrad.addColorStop(0, theme.ringStart);
  divGrad.addColorStop(0.5, theme.ringEnd);
  divGrad.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
  ctx.strokeStyle = divGrad;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  ctx.restore();

  const contentTop = y + (compact ? 26 : 34);
  const qrSize = compact ? 150 : 172;
  const logoDia = compact ? 48 : 54;

  if (showQrCode) {
    const qrX = x + w - qrSize;
    const qrY = contentTop;
    drawScannableQrBox(ctx, qrX, qrY, qrSize, getCachedQrMatrix(), theme);

    // Left brand + tagline + bold URL + micro-copy
    const leftMaxW = qrX - x - 34;
    const logoCx = x + logoDia / 2;
    const logoCy = contentTop + logoDia / 2 + 8;
    drawCircularBrandLogo(ctx, logoCx, logoCy, logoDia, logoAsset, theme);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${compact ? 25 : 29}px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Eat Smart. Live Healthy.', x + logoDia + 18, logoCy - 1);

    ctx.font = `700 ${compact ? 23 : 26}px ${FONT_MONO}`;
    ctx.fillStyle = theme.urlColor;
    ctx.textBaseline = 'top';
    const urlY = contentTop + logoDia + (compact ? 24 : 30);
    ctx.fillText(truncateTextToWidth(ctx, NUTRISENSE_DISPLAY_HOST, leftMaxW), x, urlY);

    ctx.font = `500 ${compact ? 18 : 20}px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.fillText(
      truncateTextToWidth(ctx, 'Scan to try the free AI Nutrition Copilot', leftMaxW),
      x,
      urlY + (compact ? 36 : 42)
    );
    ctx.restore();
  } else {
    // Balanced wide layout when QR is toggled OFF
    const centerX = x + w / 2;
    const rowY = contentTop + (compact ? 38 : 54);
    drawCircularBrandLogo(ctx, x + logoDia / 2, rowY, logoDia, logoAsset, theme);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${compact ? 26 : 30}px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Eat Smart. Live Healthy.', x + logoDia + 18, rowY - 12);

    ctx.font = `500 ${compact ? 18 : 20}px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.70)';
    ctx.fillText('Free AI Nutrition Copilot · Adaptive Meal Planner', x + logoDia + 18, rowY + 18);

    ctx.textAlign = 'right';
    ctx.font = `700 ${compact ? 22 : 25}px ${FONT_MONO}`;
    ctx.fillStyle = theme.urlColor;
    ctx.fillText(NUTRISENSE_DISPLAY_HOST, x + w, rowY);

    // Quiet bottom caption when story has extra height
    if (!compact) {
      ctx.textAlign = 'center';
      ctx.font = `600 16px ${FONT_BODY}`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.60)';
      drawTrackedText(ctx, 'NUTRISENSE · PERSONALIZED WEEKLY RECAP', centerX, rowY + 86, 3.0, 'center');
    }
    ctx.restore();
  }
}

/**
 * Renders the full-resolution Weekly NutriCard onto `canvas`.
 * Supports `format: 'story' | 'post'` (`1080×1920` / `1080×1350`) and `theme: 'obsidian' | 'aqua' | 'frost'`.
 */
export async function renderWeeklyNutriCardToCanvas(
  canvas,
  stats,
  {
    format = 'story',
    themeId = 'obsidian',
    hideExactNumbers = false,
    showQrCode = true,
  } = {}
) {
  if (!canvas) return null;

  const fmt = CARD_FORMATS[format] || CARD_FORMATS.story;
  const theme = CARD_THEMES[themeId] || CARD_THEMES.obsidian;

  // Ensure Outfit, Plus Jakarta Sans, and JetBrains Mono are loaded before drawing
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
    } catch {
      // Proceed cleanly with loaded fonts
    }
  }

  const logoAsset = await preloadBrandLogo();

  if (canvas.width !== fmt.width || canvas.height !== fmt.height) {
    canvas.width = fmt.width;
    canvas.height = fmt.height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const W = fmt.width;
  const H = fmt.height;
  const padX = 66;
  const contentW = W - padX * 2;

  ctx.clearRect(0, 0, W, H);
  drawBackdrop(ctx, W, H, theme);

  if (fmt.id === 'story') {
    // ── 9:16 STORY LAYOUT (1080 × 1920) ─────────────────────────────────────────
    // 1. Top Brand Header
    const logoDia = 92;
    const headerTop = 64;
    const logoCx = padX + logoDia / 2;
    const logoCy = headerTop + logoDia / 2;
    drawCircularBrandLogo(ctx, logoCx, logoCy, logoDia, logoAsset, theme);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 44px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('NutriSense', padX + logoDia + 22, logoCy - 14);

    ctx.font = `500 21px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    const subMember = stats.isSampleData
      ? 'Sample Full-Week Preview'
      : stats.memberLabel || 'Weekly Nutrition Wrapped';
    ctx.fillText(truncateTextToWidth(ctx, subMember, 380), padX + logoDia + 24, logoCy + 24);

    // Right frosted pill "WEEKLY NUTRICARD" + date range below
    const pillW = 286;
    const pillH = 42;
    const pillX = W - padX - pillW;
    const pillY = headerTop + 6;
    roundRectPath(ctx, pillX, pillY, pillW, pillH, 21);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = `700 15px ${FONT_BODY}`;
    ctx.fillStyle = theme.accentPrimary;
    drawTrackedText(ctx, 'WEEKLY NUTRICARD', pillX + pillW / 2, pillY + pillH / 2 + 1, 2.2, 'center');

    ctx.font = `600 20px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.80)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(stats.dateRange || '', W - padX, pillY + pillH + 14);
    ctx.restore();

    // 2. Hero NutriScore Ring + Persona Badge
    const ringCy = 356;
    drawNutriScoreRing(ctx, W / 2, ringCy, 142, 22, stats.nutriScore, theme);

    drawPersonaPill(ctx, W / 2, 534, stats.persona?.title, theme, { align: 'center', fontSize: 22 });

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `500 22px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
    ctx.fillText(
      truncateTextToWidth(ctx, stats.persona?.subtitle || '', contentW - 40),
      W / 2,
      604
    );
    ctx.restore();

    // 3. 2×2 Frosted Glass Bento Grid
    drawBentoGrid(ctx, padX, 662, contentW, 190, 26, stats, { hideExactNumbers, theme });

    // 4. Top 3 Fuel Dishes Card
    drawTopDishesPanel(ctx, padX, 1104, contentW, 344, stats, { hideExactNumbers, theme });

    // 5. 1-Line Coach Highlight Strip
    drawCoachHighlightStrip(ctx, padX, 1476, contentW, 88, stats.coachHighlight, theme);

    // 6. Organic Marketing Footer + Real Scannable QR Code
    drawMarketingFooter(ctx, padX, 1604, contentW, {
      logoAsset,
      showQrCode,
      theme,
      compact: false,
    });
  } else {
    // ── 4:5 FEED POST LAYOUT (1080 × 1350) ──────────────────────────────────────
    // 1. Compact Brand Header
    const logoDia = 74;
    const headerTop = 44;
    const logoCx = padX + logoDia / 2;
    const logoCy = headerTop + logoDia / 2;
    drawCircularBrandLogo(ctx, logoCx, logoCy, logoDia, logoAsset, theme);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 38px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('NutriSense', padX + logoDia + 18, logoCy - 11);

    ctx.font = `500 19px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    const subMember = stats.isSampleData
      ? 'Sample Full-Week Preview'
      : stats.memberLabel || 'Weekly Nutrition Wrapped';
    ctx.fillText(truncateTextToWidth(ctx, subMember, 360), padX + logoDia + 20, logoCy + 20);

    const pillW = 266;
    const pillH = 38;
    const pillX = W - padX - pillW;
    const pillY = headerTop + 2;
    roundRectPath(ctx, pillX, pillY, pillW, pillH, 19);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = `700 14px ${FONT_BODY}`;
    ctx.fillStyle = theme.accentPrimary;
    drawTrackedText(ctx, 'WEEKLY NUTRICARD', pillX + pillW / 2, pillY + pillH / 2 + 1, 2.0, 'center');

    ctx.font = `600 18px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.80)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(stats.dateRange || '', W - padX, pillY + pillH + 10);
    ctx.restore();

    // 2. Editorial Split Hero (Ring on Left + Persona & Coach Highlight on Right)
    const ringCx = padX + 132;
    const ringCy = 266;
    drawNutriScoreRing(ctx, ringCx, ringCy, 108, 18, stats.nutriScore, theme);

    const rightX = padX + 292;
    const rightW = contentW - 292;
    drawPersonaPill(ctx, rightX, 174, stats.persona?.title, theme, { align: 'left', fontSize: 19 });

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `600 22px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.86)';
    ctx.fillText(truncateTextToWidth(ctx, stats.persona?.subtitle || '', rightW), rightX, 240);

    // Compact highlight box on right side of editorial hero
    roundRectPath(ctx, rightX, 286, rightW, 84, 20);
    const hlGrad = ctx.createLinearGradient(rightX, 286, rightX + rightW, 286);
    hlGrad.addColorStop(0, theme.accentSoft);
    hlGrad.addColorStop(1, 'rgba(255, 255, 255, 0.03)');
    ctx.fillStyle = hlGrad;
    ctx.fill();
    ctx.strokeStyle = theme.accentBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Wrapped 2-line coach insight inside right callout
    ctx.font = `600 19px ${FONT_BODY}`;
    ctx.fillStyle = '#F8FAFC';
    drawWrappedLines(ctx, `“${stats.coachHighlight}”`, rightX + 22, 306, rightW - 44, 26, 2);
    ctx.restore();

    // 3. 2×2 Frosted Glass Bento Grid
    drawBentoGrid(ctx, padX, 412, contentW, 148, 22, stats, { hideExactNumbers, theme });

    // 4. Top 3 Fuel Dishes Card
    drawTopDishesPanel(ctx, padX, 756, contentW, 294, stats, { hideExactNumbers, theme });

    // 5. Organic Marketing Footer + Real Scannable QR Code
    drawMarketingFooter(ctx, padX, 1082, contentW, {
      logoAsset,
      showQrCode,
      theme,
      compact: true,
    });
  }

  return { width: W, height: H, format: fmt.id, theme: theme.id };
}

function drawWrappedLines(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  lines.forEach((line, idx) => {
    const fitted =
      idx === maxLines - 1 ? truncateTextToWidth(ctx, line, maxWidth) : line;
    ctx.fillText(fitted, x, y + idx * lineHeight);
  });
}

/**
 * Exports the rendered canvas as a crisp lossless PNG Blob.
 */
export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (!canvas) {
      reject(new Error('Canvas element unavailable'));
      return;
    }
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode PNG image'));
      },
      'image/png',
      1.0
    );
  });
}

export function buildWeeklyCardFilename(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `NutriSense-Weekly-Card-${y}-${m}-${d}.png`;
}
