// Física determinística sem spam de rede para mídias do palco (Logo do DVD & Gravidade) — KamiHub v1.8.0
// Apenas { mode, vx, vy, t0, seed } trafega uma vez; todos os clientes e "Ver no jogo" avaliam a mesma posição.

export const STAGE_PHYSICS_MODES = Object.freeze(['none', 'dvd', 'gravity']);

export const STAGE_PHYSICS_META = Object.freeze({
  none: Object.freeze({ id: 'none', label: 'Parado', icon: '💿' }),
  dvd: Object.freeze({ id: 'dvd', label: 'Logo do DVD', icon: '💿' }),
  gravity: Object.freeze({ id: 'gravity', label: 'Gravidade', icon: '⬇' }),
});

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const round4 = (v) => Math.round(v * 10000) / 10000;

function seededFloat(seed, salt = 0) {
  let x = ((Math.trunc(seed) ^ Math.imul(salt + 1, 0x9e3779b1)) | 0);
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

/**
 * Normaliza configuração de física. Retorna `null` se desligada ('none') ou inválida.
 */
export function normalizeStagePhysics(p) {
  if (!p || typeof p !== 'object') return null;
  const mode = typeof p.mode === 'string' ? p.mode.trim().toLowerCase() : 'none';
  if (mode !== 'dvd' && mode !== 'gravity') return null;
  const vx = Number.isFinite(p.vx) ? clamp(p.vx, -1.5, 1.5) : 0.18;
  const vy = Number.isFinite(p.vy) ? clamp(p.vy, -1.5, 1.5) : 0.19;
  const t0 = Number.isFinite(p.t0) && p.t0 >= 0 ? Math.round(p.t0) : 0;
  const seed = Number.isSafeInteger(p.seed) ? p.seed : (Math.trunc(Number(p.seed)) || 1);
  return Object.freeze({
    mode,
    vx: round4(vx),
    vy: round4(vy),
    t0,
    seed,
  });
}

export function nextStagePhysicsMode(current) {
  const mode = typeof current === 'string'
    ? current.trim().toLowerCase()
    : (current && typeof current === 'object' ? String(current.mode || 'none').toLowerCase() : 'none');
  if (mode === 'dvd') return 'gravity';
  if (mode === 'gravity') return 'none';
  return 'dvd';
}

/**
 * Cria o estado inicial sincronizável de física ('dvd' ou 'gravity') a partir de um seed.
 */
export function createPhysicsState(mode, xNorm = 0.5, yNorm = 0.5, nowMs = Date.now(), seedInput) {
  const cleanMode = typeof mode === 'string' ? mode.trim().toLowerCase() : 'none';
  if (cleanMode !== 'dvd' && cleanMode !== 'gravity') return null;

  const seed = Number.isSafeInteger(seedInput)
    ? seedInput
    : (((Math.floor(Math.random() * 0x7ffffffe) + 1) ^ (Math.round(nowMs) & 0x7fffffff)) | 1);
  const t0 = Number.isFinite(nowMs) && nowMs >= 0 ? Math.round(nowMs) : Date.now();

  if (cleanMode === 'dvd') {
    const r1 = seededFloat(seed, 1);
    const r2 = seededFloat(seed, 2);
    const dirX = xNorm > 0.72 ? -1 : xNorm < 0.28 ? 1 : (seededFloat(seed, 3) < 0.5 ? -1 : 1);
    const dirY = yNorm > 0.72 ? -1 : yNorm < 0.28 ? 1 : (seededFloat(seed, 4) < 0.5 ? -1 : 1);
    const magX = 0.16 + r1 * 0.05; // 0.16..0.21 / s
    const magY = 0.17 + r2 * 0.05; // 0.17..0.22 / s (levemente diferente para varrer toda a tela)
    return Object.freeze({
      mode: 'dvd',
      vx: round4(dirX * magX),
      vy: round4(dirY * magY),
      t0,
      seed,
    });
  }

  // Gravidade: impulso inicial leve para cima + deriva lateral suave com quiques amortecidos
  const dirX = xNorm > 0.7 ? -1 : xNorm < 0.3 ? 1 : (seededFloat(seed, 5) < 0.5 ? -1 : 1);
  const vx = dirX * (0.09 + seededFloat(seed, 6) * 0.1);
  const vy = -(0.24 + seededFloat(seed, 7) * 0.14);
  return Object.freeze({
    mode: 'gravity',
    vx: round4(vx),
    vy: round4(vy),
    t0,
    seed,
  });
}

/**
 * Onda triangular exata em [0, 1] para reflexão determinística de parede sem drift.
 */
export function reflect01(val) {
  if (!Number.isFinite(val)) return 0.5;
  const k = Math.floor(val);
  const f = val - k;
  return (k & 1) === 0 ? f : 1 - f;
}

/**
 * Avalia deterministicamente a posição (xNorm, yNorm), contagem de rebotes e acerto de canto (DVD).
 */
export function evaluateStagePhysics(item, rawPhysics, stageAspect = 16 / 9, nowMs = Date.now()) {
  const wNorm = clamp(Number.isFinite(item?.wNorm) ? item.wNorm : 0.22, 0.08, 0.65);
  const itemAspect = clamp(Number.isFinite(item?.aspect) ? item.aspect : 1, 0.2, 5);
  const safeStageAspect = clamp(Number.isFinite(stageAspect) && stageAspect > 0 ? stageAspect : 16 / 9, 0.25, 4);
  const rot = Number.isFinite(item?.rot) ? (((Math.round(item.rot) % 360) + 360) % 360) : 0;
  const rad = (rot * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));

  const boxW = wNorm * (c + s / itemAspect);
  const boxH = wNorm * (s + c / itemAspect) * safeStageAspect;
  const halfW = clamp(boxW / 2, 0.02, 0.45);
  const halfH = clamp(boxH / 2, 0.02, 0.45);
  const minX = halfW;
  const maxX = 1 - halfW;
  const minY = halfH;
  const maxY = 1 - halfH;

  const anchorX = clamp(Number.isFinite(item?.xNorm) ? item.xNorm : 0.5, minX, maxX);
  const anchorY = clamp(Number.isFinite(item?.yNorm) ? item.yNorm : 0.5, minY, maxY);

  const phys = normalizeStagePhysics(rawPhysics);
  if (!phys) {
    return { xNorm: anchorX, yNorm: anchorY, bounceCount: 0, cornerHit: false, cornerAtMs: 0 };
  }

  const dt = Math.max(0, (nowMs - phys.t0) / 1000);
  const spanX = Math.max(0.001, maxX - minX);
  const spanY = Math.max(0.001, maxY - minY);

  if (phys.mode === 'dvd') {
    const u0 = clamp((anchorX - minX) / spanX, 0, 1);
    const v0 = clamp((anchorY - minY) / spanY, 0, 1);
    const rawU = u0 + (phys.vx * dt) / spanX;
    const rawV = v0 + (phys.vy * dt) / spanY;
    const rx = reflect01(rawU);
    const ry = reflect01(rawV);
    const xNorm = clamp(minX + rx * spanX, minX, maxX);
    const yNorm = clamp(minY + ry * spanY, minY, maxY);
    const bounceCount = Math.abs(Math.floor(rawU)) + Math.abs(Math.floor(rawV));

    let cornerHit = false;
    let cornerAtMs = 0;

    if (dt > 0.12) {
      const nx = Math.round(rawU);
      const ny = Math.round(rawV);
      if (Math.abs(phys.vx) > 1e-6 && Math.abs(phys.vy) > 1e-6) {
        const tx = phys.t0 + (((nx - u0) * spanX) / phys.vx) * 1000;
        const ty = phys.t0 + (((ny - v0) * spanY) / phys.vy) * 1000;
        if (tx > phys.t0 + 80 && ty > phys.t0 + 80 && Math.abs(tx - ty) <= 180) {
          const hitAt = Math.round(Math.max(tx, ty));
          if (nowMs >= Math.min(tx, ty) - 20 && nowMs <= hitAt + 1400) {
            cornerHit = true;
            cornerAtMs = hitAt;
          }
        }
      }
      const distX = Math.min(rx, 1 - rx);
      const distY = Math.min(ry, 1 - ry);
      if (!cornerHit && distX <= 0.04 && distY <= 0.04) {
        cornerHit = true;
        cornerAtMs = Math.round(nowMs);
      }
    }

    return { xNorm, yNorm, bounceCount, cornerHit, cornerAtMs };
  }

  // Modo Gravidade: arco parabólico analítico por quique com amortecimento (O(<=24) mesmo para dt grande)
  const G = 1.65; // aceleração em alturas normalizadas / s²
  const RESTITUTION = 0.72;
  const DRAG_X = 0.32;

  const u0 = clamp((anchorX - minX) / spanX, 0, 1);
  const travelX = phys.vx * ((1 - Math.exp(-DRAG_X * dt)) / DRAG_X);
  const rawU = u0 + travelX / spanX;
  const rx = reflect01(rawU);
  const xNorm = clamp(minX + rx * spanX, minX, maxX);
  let bounceCount = Math.abs(Math.floor(rawU));

  let y = anchorY;
  let vy = phys.vy;
  let t = 0;

  for (let iter = 0; iter < 24 && t < dt; iter += 1) {
    // Verifica possível colisão com o teto antes do ápice se subindo rápido
    if (vy < 0) {
      const apexY = y - (vy * vy) / (2 * G);
      if (apexY < minY) {
        const disc = Math.max(0, vy * vy - 2 * G * (y - minY));
        const tc = (-vy - Math.sqrt(disc)) / G;
        if (tc > 1e-5 && t + tc < dt) {
          t += tc;
          const vHit = vy + G * tc;
          y = minY;
          vy = Math.abs(vHit) * RESTITUTION;
          bounceCount += 1;
          continue;
        }
      }
    }

    // Tempo até atingir o chão (maxY)
    const distFloor = Math.max(0, maxY - y);
    const tf = (-vy + Math.sqrt(Math.max(0, vy * vy + 2 * G * distFloor))) / G;
    if (t + tf >= dt || !Number.isFinite(tf)) {
      const rem = dt - t;
      y = clamp(y + vy * rem + 0.5 * G * rem * rem, minY, maxY);
      break;
    }

    t += Math.max(tf, 1e-4);
    const vImpact = vy + G * tf;
    y = maxY;
    vy = -Math.abs(vImpact) * RESTITUTION;
    bounceCount += 1;

    if (Math.abs(vy) < 0.05) {
      y = maxY;
      break;
    }
  }

  return {
    xNorm,
    yNorm: clamp(y, minY, maxY),
    bounceCount,
    cornerHit: false,
    cornerAtMs: 0,
  };
}

const CONFETTI_COLORS = Object.freeze([
  '#ffd23c', '#ff3dc8', '#00f0ff', '#48d964', '#ff4f64', '#fff4dc', '#9955ff',
]);

/**
 * Desenha explosão de confetes pixel-art 16-bit quando o Logo do DVD bate no canto da tela!
 */
export function drawCornerConfetti(ctx, w, h, elapsedMs, seed = 1, originX = w / 2, originY = h / 2) {
  if (!ctx || !(w > 0 && h > 0) || !Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs > 1400) return;

  const t = elapsedMs / 1000;
  const fade = elapsedMs > 950 ? clamp(1 - (elapsedMs - 950) / 450, 0, 1) : 1;
  const minDim = Math.min(w, h);
  const spread = Math.max(70, minDim * 0.34);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = fade;

  for (let i = 0; i < 28; i += 1) {
    const angle = seededFloat(seed, i * 3 + 1) * Math.PI * 2;
    const speed = (0.45 + seededFloat(seed, i * 3 + 2) * 0.95) * spread;
    const px = Math.round(originX + Math.cos(angle) * speed * t);
    const py = Math.round(originY + Math.sin(angle) * speed * t + 0.5 * spread * 1.35 * t * t);
    const size = i % 3 === 0 ? 7 : i % 2 === 0 ? 5 : 4;
    const col = CONFETTI_COLORS[i % CONFETTI_COLORS.length];

    ctx.fillStyle = '#1a1020';
    ctx.fillRect(px - 1, py - 1, size + 2, size + 2);
    ctx.fillStyle = col;
    ctx.fillRect(px, py, size, size);
  }

  // Selo retrô rápido "CANTO!" ao bater no canto
  if (elapsedMs < 950) {
    const badgeX = clamp(Math.round(originX), 52, Math.max(52, w - 52));
    const badgeY = clamp(Math.round(originY - 18 - t * 24), 24, Math.max(24, h - 24));
    const bw = 92;
    const bh = 24;
    ctx.fillStyle = '#1a1020';
    ctx.fillRect(badgeX - bw / 2 - 2, badgeY - bh / 2 - 2, bw + 4, bh + 4);
    ctx.fillStyle = '#ffd23c';
    ctx.fillRect(badgeX - bw / 2, badgeY - bh / 2, bw, bh);
    ctx.font = 'bold 14px "Consolas", "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1a1020';
    ctx.fillText('★ CANTO! ★', badgeX, badgeY + 1);
  }

  ctx.restore();
}
