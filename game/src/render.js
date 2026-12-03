// render.js — the pseudo-3D night renderer for NEON FREEWAY.
// Projects the road ribbon onto the canvas, draws the neon sky, the city
// skyline, the road with glowing edges, roadside furniture, traffic and the
// player's car. Everything is drawn with plain canvas paths — no images, no
// network — so the frame is a pure render of this file's own code.

import { SEGMENT_LENGTH, ROAD_WIDTH, LANES, RUMBLE_LENGTH, LAP_SEGMENTS } from './track.js';

export const CAMERA_HEIGHT = 1000;
export const CAMERA_DEPTH = 0.84;
export const DRAW_DISTANCE = 180;
const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;

// Night palette (all glows are canvas shadowBlur, no images).
const SKY_TOP = [26, 8, 46];
const SKY_BOTTOM = [10, 5, 24];
const FOG_COLOR = [11, 7, 22];
const GROUND_A = [13, 10, 26];
const GROUND_B = [15, 12, 30];
const ROAD_A = [22, 18, 34];
const ROAD_B = [25, 20, 38];
const RUMBLE_A = [255, 46, 166];
const RUMBLE_B = [20, 12, 46];
const LANE_COLOR = [0, 229, 255];
const EDGE_COLOR = [0, 229, 255];

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function css(c, alpha = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`;
}

// Stars and skyline, fixed at load so the sky is stable frame to frame.
const STARS = [];
for (let i = 0; i < 140; i++) {
  STARS.push({ x: Math.random(), y: Math.random() * 0.42, r: Math.random() * 1.4 + 0.4, tw: Math.random() * 6.28 });
}
const SKYLINE = [];
{
  let x = 0;
  while (x < 2200) {
    const w = 40 + Math.random() * 90;
    const h = 40 + Math.random() * 150;
    const wins = [];
    for (let wy = 8; wy < h - 10; wy += 14) {
      for (let wx = 6; wx < w - 8; wx += 12) {
        if (Math.random() < 0.28) wins.push([wx, wy, Math.random() < 0.7 ? '#ffd76a' : '#00e5ff']);
      }
    }
    SKYLINE.push({ x, w, h, wins });
    x += w + 6 + Math.random() * 30;
  }
}

/** Project a road point to screen space. Mutates p.screen. */
function projectPoint(p, cameraX, cameraY, cameraZ, width, height) {
  p.cameraX = p.worldX - cameraX;
  p.cameraY = -cameraY;
  p.cameraZ = p.worldZ - cameraZ;
  p.scale = CAMERA_DEPTH / Math.max(p.cameraZ, 1);
  p.screenX = Math.round(width / 2 + p.scale * p.cameraX * (width / 2));
  p.screenY = Math.round(height / 2 - p.scale * p.cameraY * (height / 2));
  p.screenW = Math.round(p.scale * ROAD_WIDTH * (width / 2));
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

/** The night sky: gradient, stars, a neon moon, the city skyline. */
export function drawSky(ctx, width, height, time, skyDrift) {
  const g = ctx.createLinearGradient(0, 0, 0, height / 2);
  g.addColorStop(0, css(SKY_TOP));
  g.addColorStop(1, css(SKY_BOTTOM));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height / 2 + 2);
  // Stars.
  for (const s of STARS) {
    const a = 0.35 + 0.65 * Math.abs(Math.sin(time * 0.001 + s.tw));
    ctx.fillStyle = `rgba(255,255,255,${(a * 0.9).toFixed(2)})`;
    ctx.fillRect(s.x * width, s.y * height, s.r, s.r);
  }
  // Neon moon with a pink halo.
  const mx = width * 0.78;
  const my = height * 0.12;
  const mr = Math.min(width, height) * 0.045;
  ctx.save();
  ctx.shadowColor = '#ff2ea6';
  ctx.shadowBlur = 40;
  ctx.fillStyle = '#ffe9f6';
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,46,166,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(mx, my, mr + 6, 0, Math.PI * 2);
  ctx.stroke();
  // City skyline, drifting slowly with the road's curve.
  const horizon = height / 2;
  const totalW = SKYLINE.reduce((s, b) => s + b.w + 20, 0);
  let off = -((skyDrift % totalW) + totalW) % totalW;
  ctx.fillStyle = '#080512';
  for (let rep = 0; rep < 2; rep++) {
    let x = off + rep * totalW;
    for (const b of SKYLINE) {
      ctx.fillRect(x + b.x, horizon - b.h, b.w, b.h);
      for (const [wx, wy, c] of b.wins) {
        ctx.fillStyle = c;
        ctx.fillRect(x + b.x + wx, horizon - b.h + wy, 4, 6);
      }
      ctx.fillStyle = '#080512';
    }
  }
}

/** Draw one road segment band (ground + rumble + road + lane lines). */
function drawSegment(ctx, width, height, p1, p2, fog, isFinish) {
  const y1 = p1.screenY;
  const y2 = p2.screenY;
  if (y1 <= y2) return;
  // Ground (the dark city floor) across the whole band.
  ctx.fillStyle = css(mix(fog ? FOG_COLOR : GROUND_A, FOG_COLOR, fog));
  ctx.fillRect(0, y2, width, y1 - y2);
  // Rumble strip (neon edge) — a wider trapezoid under the road.
  const r1 = p1.screenW * 1.14;
  const r2 = p2.screenW * 1.14;
  polygon(ctx, p1.screenX - r1, y1, p1.screenX + r1, y1, p2.screenX + r2, y2, p2.screenX - r2, y2,
    css(mix(p1.rumbleColor, FOG_COLOR, fog)));
  // Asphalt.
  polygon(ctx, p1.screenX - p1.screenW, y1, p1.screenX + p1.screenW, y1,
    p2.screenX + p2.screenW, y2, p2.screenX - p2.screenW, y2,
    css(mix(p1.roadColor, FOG_COLOR, fog)));
  // Finish gantry line: a checkered strip across the road.
  if (isFinish) {
    const checks = 12;
    for (let i = 0; i < checks; i++) {
      const x1 = p1.screenX - p1.screenW + (2 * p1.screenW * i) / checks;
      const x2 = p1.screenX - p1.screenW + (2 * p1.screenW * (i + 1)) / checks;
      const x3 = p2.screenX - p2.screenW + (2 * p2.screenW * (i + 1)) / checks;
      const x4 = p2.screenX - p2.screenW + (2 * p2.screenW * i) / checks;
      polygon(ctx, x1, y1, x2, y1, x3, y2, x4, y2, i % 2 === 0 ? '#f2f2f2' : '#111111');
    }
    return;
  }
  // Neon edge lines.
  ctx.strokeStyle = css(mix(EDGE_COLOR, FOG_COLOR, fog));
  ctx.lineWidth = Math.max(1, p1.screenW * 0.02);
  ctx.beginPath();
  ctx.moveTo(p1.screenX - p1.screenW, y1);
  ctx.lineTo(p2.screenX - p2.screenW, y2);
  ctx.moveTo(p1.screenX + p1.screenW, y1);
  ctx.lineTo(p2.screenX + p2.screenW, y2);
  ctx.stroke();
  // Lane dashes (cyan), only on the lighter asphalt bands.
  if (p1.lane) {
    ctx.strokeStyle = css(mix(LANE_COLOR, FOG_COLOR, fog));
    ctx.lineWidth = Math.max(1, p1.screenW * 0.012);
    for (let lane = 1; lane < LANES; lane++) {
      const lx1 = p1.screenX - p1.screenW + (2 * p1.screenW * lane) / LANES;
      const lx2 = p2.screenX - p2.screenW + (2 * p2.screenW * lane) / LANES;
      ctx.beginPath();
      ctx.moveTo(lx1, y1);
      ctx.lineTo(lx2, y2);
      ctx.stroke();
    }
  }
}

/** Draw a roadside object (pole / billboard / tower) at its projected spot. */
function drawRoadside(ctx, obj, sx, sy, scale, width, height, fog) {
  if (sy < height * 0.42 || sy > height) return;
  const a = Math.max(0, 1 - fog);
  ctx.save();
  ctx.globalAlpha = a;
  if (obj.kind === 'pole') {
    const h = 90 * scale;
    const w = Math.max(2, 6 * scale);
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 18 * scale;
    ctx.fillStyle = '#aef4ff';
    ctx.fillRect(sx - w / 2, sy - h, w, h);
    ctx.beginPath();
    ctx.arc(sx, sy - h, Math.max(2, 7 * scale), 0, Math.PI * 2);
    ctx.fillStyle = '#e8fbff';
    ctx.fill();
  } else if (obj.kind === 'board') {
    const w = 150 * scale;
    const h = 62 * scale;
    ctx.fillStyle = '#0d0820';
    ctx.fillRect(sx - w / 2, sy - h, w, h);
    ctx.strokeStyle = '#ff2ea6';
    ctx.lineWidth = Math.max(1, 3 * scale);
    ctx.shadowColor = '#ff2ea6';
    ctx.shadowBlur = 16 * scale;
    ctx.strokeRect(sx - w / 2, sy - h, w, h);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ff2ea6';
    ctx.font = `bold ${Math.max(8, 22 * scale)}px "Arial Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(obj.board, sx, sy - h / 2);
  } else {
    const w = 110 * scale;
    const h = 210 * scale;
    ctx.fillStyle = '#0a0616';
    ctx.fillRect(sx - w / 2, sy - h, w, h);
    ctx.fillStyle = 'rgba(255,215,106,0.85)';
    const cols = Math.max(2, Math.floor(w / 14));
    const rows = Math.max(3, Math.floor(h / 18));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r * 7 + c * 3 + (obj.side + 2)) % 5 === 0) {
          ctx.fillRect(sx - w / 2 + 6 + c * 14, sy - h + 8 + r * 18, 6, 8);
        }
      }
    }
  }
  ctx.restore();
}

/** Draw a car from behind at screen position, scaled to its distance. */
function drawCarShape(ctx, x, y, w, color, glow, isPlayer, steer) {
  const h = w * 0.42;
  ctx.save();
  ctx.translate(x, y);
  if (isPlayer) ctx.rotate(steer * 0.04);
  // Neon underglow.
  ctx.shadowColor = glow;
  ctx.shadowBlur = w * 0.25;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(0, h * 0.42, w * 0.52, h * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  // Body: low, wide, wedge rear.
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, h * 0.32);
  ctx.lineTo(-w * 0.46, -h * 0.18);
  ctx.lineTo(-w * 0.34, -h * 0.42);
  ctx.lineTo(w * 0.34, -h * 0.42);
  ctx.lineTo(w * 0.46, -h * 0.18);
  ctx.lineTo(w * 0.5, h * 0.32);
  ctx.closePath();
  ctx.fill();
  // Rear window.
  ctx.fillStyle = '#0a0f1e';
  ctx.beginPath();
  ctx.moveTo(-w * 0.3, -h * 0.36);
  ctx.lineTo(w * 0.3, -h * 0.36);
  ctx.lineTo(w * 0.24, -h * 0.14);
  ctx.lineTo(-w * 0.24, -h * 0.14);
  ctx.closePath();
  ctx.fill();
  // Spoiler.
  ctx.fillStyle = '#05070d';
  ctx.fillRect(-w * 0.44, -h * 0.44, w * 0.88, h * 0.07);
  // Taillights: full-width neon bar.
  ctx.shadowColor = '#ff1f4d';
  ctx.shadowBlur = w * 0.12;
  ctx.fillStyle = '#ff2b4d';
  ctx.fillRect(-w * 0.42, -h * 0.12, w * 0.84, h * 0.09);
  ctx.shadowBlur = 0;
  // Wheels.
  ctx.fillStyle = '#05060a';
  ctx.fillRect(-w * 0.52, h * 0.08, w * 0.1, h * 0.26);
  ctx.fillRect(w * 0.42, h * 0.08, w * 0.1, h * 0.26);
  ctx.restore();
}

/** Light rain streaks, faster when the car is faster. */
const RAIN = [];
for (let i = 0; i < 90; i++) {
  RAIN.push({ x: Math.random(), y: Math.random(), l: 10 + Math.random() * 14, v: 0.5 + Math.random() * 0.7 });
}
export function drawRain(ctx, width, height, time, speedPercent) {
  ctx.save();
  ctx.strokeStyle = 'rgba(170,220,255,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const d of RAIN) {
    const y = ((d.y + time * 0.0006 * d.v * (0.5 + speedPercent)) % 1) * height;
    const x = ((d.x + time * 0.00004 * speedPercent) % 1) * width;
    ctx.moveTo(x, y);
    ctx.lineTo(x - d.l * 0.25, y + d.l);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Render one frame.
 * s: { segments, position, playerX, speed, speedPercent, steer, width, height,
 *      time, traffic: [{segmentIndex, offset, color, glow, w}], lap }
 */
export function renderGame(ctx, s) {
  const { width, height } = s;
  const baseSegment = Math.floor(s.position / SEGMENT_LENGTH);
  const basePercent = (s.position % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerSegment = s.segments[Math.min(baseSegment, s.segments.length - 1)];
  const playerPercent = basePercent;
  const playerX = s.playerX * ROAD_WIDTH;
  const cameraX = playerX + playerSegment.x;
  const cameraY = CAMERA_HEIGHT;
  const cameraZ = s.position - PLAYER_Z;

  drawSky(ctx, width, height, s.time, playerSegment.x * 0.05);

  // Project and draw segments far -> near.
  const maxN = Math.min(DRAW_DISTANCE, s.segments.length - baseSegment - 1);
  const projected = [];
  for (let n = 0; n <= maxN; n++) {
    const seg = s.segments[baseSegment + n];
    const p1 = { worldX: seg.x, worldZ: seg.index * SEGMENT_LENGTH };
    const p2 = { worldX: (s.segments[Math.min(baseSegment + n + 1, s.segments.length - 1)] || seg).x, worldZ: (seg.index + 1) * SEGMENT_LENGTH };
    projectPoint(p1, cameraX, cameraY, cameraZ, width, height);
    projectPoint(p2, cameraX, cameraY, cameraZ, width, height);
    const fog = Math.pow(n / DRAW_DISTANCE, 2) * 0.92;
    const band = Math.floor((seg.index / RUMBLE_LENGTH) % 2);
    p1.roadColor = band === 0 ? ROAD_A : ROAD_B;
    p1.rumbleColor = band === 0 ? RUMBLE_A : RUMBLE_B;
    p1.lane = band === 0;
    p1.fog = fog;
    p1.seg = seg;
    p1.p2 = p2;
    projected.push(p1);
  }
  // Draw road bands far -> near. projected[n] is the near edge of segment
  // base+n and projected[n].p2 its far edge.
  for (let n = projected.length - 1; n >= 0; n--) {
    const p1 = projected[n];
    const p2 = p1.p2;
    const isFinish = p1.seg.index % LAP_SEGMENTS === 0 && p1.seg.index > 0;
    drawSegment(ctx, width, height, p1, p2, p1.fog, isFinish);
  }
  // Sprites far -> near: roadside furniture, then traffic cars.
  for (let n = projected.length - 1; n >= 0; n--) {
    const p = projected[n];
    const seg = p.seg;
    for (const obj of seg.roadside) {
      const objX = seg.x + obj.side * (ROAD_WIDTH * 1.35);
      const scale = CAMERA_DEPTH / Math.max(p.cameraZ, 1);
      const sx = width / 2 + scale * (objX - cameraX) * (width / 2);
      drawRoadside(ctx, obj, sx, p.screenY, scale * (width / 2) / 1000, width, height, p.fog);
    }
  }
  // Traffic cars, far -> near.
  const cars = [...s.traffic].sort((a, b) => b.z - a.z);
  for (const car of cars) {
    const rel = car.z - s.position;
    if (rel < 0 || rel > DRAW_DISTANCE * SEGMENT_LENGTH) continue;
    const scale = CAMERA_DEPTH / Math.max(rel + PLAYER_Z, 1);
    const sx = width / 2 + scale * (car.offset * ROAD_WIDTH + playerSegment.x - cameraX + (car.segX - playerSegment.x)) * (width / 2);
    const sy = height / 2 + scale * CAMERA_HEIGHT * (height / 2);
    const w = scale * ROAD_WIDTH * (width / 2) * 0.42;
    if (w < 3 || sy < height * 0.42 || sy > height) continue;
    drawCarShape(ctx, sx, sy, Math.min(w, width * 0.5), car.color, car.glow, false, 0);
  }

  // Player car: bottom centre, sized to sit clear of the progress bar.
  const carW = Math.min(width * 0.22, 280);
  const bob = Math.sin(s.time * 0.02) * s.speedPercent * 1.5;
  const carX = width / 2 + s.steer * carW * 0.35;
  const carY = height - carW * 0.30 + bob;
  drawCarShape(ctx, carX, carY, carW, '#c81e4e', '#ff2ea6', true, s.steer);

  // Speed streaks at high speed.
  if (s.speedPercent > 0.75) {
    ctx.save();
    ctx.strokeStyle = `rgba(0,229,255,${((s.speedPercent - 0.75) * 0.9).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const yy = Math.random() * height * 0.7;
      const xx = Math.random() < 0.5 ? Math.random() * width * 0.12 : width - Math.random() * width * 0.12;
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx + (xx < width / 2 ? -30 : 30) * s.speedPercent, yy + 8);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawRain(ctx, width, height, s.time, s.speedPercent);
}
