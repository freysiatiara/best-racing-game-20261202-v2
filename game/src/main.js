// main.js — NEON FREEWAY game loop: input, driving physics, traffic,
// laps, the clock, the HUD, and the ?shot= presets the screenshots use.
// The road is a ribbon of segments (track.js); the frame is drawn by
// render.js; the engine hum comes from audio.js.

import { buildFreeway, segmentAt, lapOf, distanceInLap, crossedFinishLine, SEGMENT_LENGTH, ROAD_WIDTH, LAP_LENGTH, TOTAL_LAPS } from './track.js';
import { renderGame, CAMERA_HEIGHT, DRAW_DISTANCE } from './render.js';
import { createEngineSound } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const el = (id) => document.getElementById(id);
const statusEl = el('status');

// ---- tuning ----
const MAX_SPEED = 6000;            // track units / second (~320 km/h on the dial)
const ACCEL = MAX_SPEED / 4;
const BRAKE = -MAX_SPEED * 1.2;
const COAST = -MAX_SPEED / 6;
const OFFROAD_DECEL = -MAX_SPEED / 1.2;
const OFFROAD_LIMIT = MAX_SPEED / 4;
const CENTRIFUGAL = 0.32;
const STEER_RATE = 2.4;
const START_TIME = 90;
const LAP_TIME_BONUS = 25;
const TRAFFIC_COUNT = 22;

const TRAFFIC_COLORS = [
  { color: '#f5c542', glow: '#ffd76a' }, // taxi
  { color: '#e8e8e8', glow: '#ffffff' }, // sedan
  { color: '#2b6cff', glow: '#5aa0ff' }, // coupe
  { color: '#e33e2b', glow: '#ff6a55' }, // sports
  { color: '#7a4dff', glow: '#a885ff' }, // van
];

// Deterministic RNG so a ?shot= scene renders the same every time.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- state ----
const segments = buildFreeway();
const sound = createEngineSound();
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const seed = parseInt(params.get('seed') || '7', 10);
const rng = mulberry32(seed);

const state = {
  mode: 'title', // title | countdown | racing | finished | timeout
  position: 0,
  playerX: 0,
  speed: 0,
  steer: 0,
  lap: 1,
  timeLeft: START_TIME,
  overtakes: 0,
  totalTime: 0,
  count: 3,
  countTimer: 0,
  message: '',
  messageTimer: 0,
  shake: 0,
  invulnerable: 0,
  boost: 0,
  traffic: [],
  time: 0,
};

function resetTraffic() {
  state.traffic = [];
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    state.traffic.push(spawnTrafficCar(2000 + rng() * 52000, true));
  }
}

function spawnTrafficCar(z, initial) {
  const c = TRAFFIC_COLORS[Math.floor(rng() * TRAFFIC_COLORS.length)];
  return {
    z,
    offset: (rng() * 1.5 - 0.75),
    speed: 2600 + rng() * 1800,
    color: c.color,
    glow: c.glow,
    passed: false,
    segX: 0,
    initial: !!initial,
  };
}

function showMessage(big, sub, seconds) {
  el('msg-big').textContent = big;
  el('msg-sub').textContent = sub;
  state.messageTimer = seconds;
}

function hideMessage() {
  el('msg-big').textContent = '';
  el('msg-sub').textContent = '';
  state.messageTimer = 0;
}

function updateHud() {
  el('lap-num').textContent = Math.min(state.lap, TOTAL_LAPS) + '/' + TOTAL_LAPS;
  el('time-num').textContent = Math.max(0, Math.ceil(state.timeLeft));
  el('speed-num').textContent = Math.round((state.speed / MAX_SPEED) * 320);
  el('pos-num').textContent = state.overtakes;
  const inLap = distanceInLap(state.position);
  el('prog-fill').style.width = ((inLap / LAP_LENGTH) * 100).toFixed(1) + '%';
  el('prog-dist').textContent = (state.position / 50000).toFixed(1) + ' KM';
  statusEl.textContent = `Lap ${Math.min(state.lap, TOTAL_LAPS)} of ${TOTAL_LAPS}, ` +
    `${Math.round((state.speed / MAX_SPEED) * 320)} kilometres per hour, ` +
    `${Math.max(0, Math.ceil(state.timeLeft))} seconds left, ${state.overtakes} overtakes.`;
}

function startCountdown() {
  state.mode = 'countdown';
  state.count = 3;
  state.countTimer = 0;
  el('hud-title').style.display = 'none';
  showMessage('3', 'GET READY', 10);
  sound.start();
}

function startRace() {
  state.position = 0;
  state.playerX = 0;
  state.speed = 0;
  state.lap = 1;
  state.timeLeft = START_TIME;
  state.overtakes = 0;
  state.totalTime = 0;
  state.invulnerable = 0;
  state.boost = 0;
  resetTraffic();
  startCountdown();
}

// ---- input ----
const keys = {};
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  sound.start();
  if (e.key === 'Enter' && state.mode === 'title') startRace();
  if ((e.key === 'r' || e.key === 'R') && state.mode !== 'title') startRace();
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
el('hud-title').addEventListener('click', () => { if (state.mode === 'title') startRace(); });
canvas.addEventListener('click', () => { if (state.mode === 'title') startRace(); });

// ---- update ----
function update(dt) {
  state.time += dt * 1000;
  if (state.mode === 'countdown') {
    state.countTimer += dt;
    const step = Math.floor(state.countTimer / 0.7);
    if (step === 0) showMessage('3', 'GET READY', 10);
    else if (step === 1) showMessage('2', 'GET READY', 10);
    else if (step === 2) showMessage('1', 'GET READY', 10);
    else if (step === 3) {
      showMessage('GO!', '', 0.8);
      state.mode = 'racing';
    }
    return;
  }
  if (state.mode !== 'racing') return;

  state.totalTime += dt;
  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    state.mode = 'timeout';
    showMessage('TIME UP', `YOU REACHED LAP ${Math.min(state.lap, TOTAL_LAPS)} OF ${TOTAL_LAPS}`, 999);
    sound.stop();
    updateHud();
    return;
  }
  if (state.messageTimer > 0) {
    state.messageTimer -= dt;
    if (state.messageTimer <= 0) hideMessage();
  }
  if (state.invulnerable > 0) state.invulnerable -= dt;
  if (state.boost > 0) state.boost -= dt;
  if (state.shake > 0) state.shake -= dt * 3;

  const speedPercent = state.speed / MAX_SPEED;
  const playerSegment = segmentAt(segments, state.position + CAMERA_HEIGHT * 0.84);

  // Steering + centrifugal push on curves.
  const left = keys['arrowleft'] || keys['a'];
  const right = keys['arrowright'] || keys['d'];
  const targetSteer = (left ? -1 : 0) + (right ? 1 : 0);
  state.steer += (targetSteer - state.steer) * Math.min(1, dt * 10);
  const dx = dt * STEER_RATE * speedPercent;
  state.playerX += state.steer * dx;
  state.playerX -= dx * speedPercent * playerSegment.curve * CENTRIFUGAL;

  // Throttle / brake / coast.
  const up = keys['arrowup'] || keys['w'];
  const down = keys['arrowdown'] || keys['s'];
  if (up) state.speed += ACCEL * dt;
  else if (down) state.speed += BRAKE * dt;
  else state.speed += COAST * dt;
  // Off the road: capped speed and a hard drag.
  const offRoad = Math.abs(state.playerX) > 1;
  if (offRoad) {
    if (state.speed > OFFROAD_LIMIT) state.speed += OFFROAD_DECEL * dt;
    state.shake = Math.max(state.shake, 0.25);
  }
  if (state.boost > 0) state.speed += ACCEL * 0.6 * dt;
  state.speed = Math.max(0, Math.min(state.speed, MAX_SPEED));
  state.playerX = Math.max(-1.7, Math.min(1.7, state.playerX));

  // Move along the road.
  const prevPosition = state.position;
  state.position += state.speed * dt;
  if (crossedFinishLine(prevPosition, state.position)) {
    state.lap = lapOf(state.position);
    if (state.lap > TOTAL_LAPS) {
      state.mode = 'finished';
      showMessage('FINISH!', `TOTAL TIME ${state.totalTime.toFixed(1)}s  ·  ${state.overtakes} OVERTAKES`, 999);
      sound.stop();
      updateHud();
      return;
    }
    state.timeLeft += LAP_TIME_BONUS;
    showMessage(state.lap === TOTAL_LAPS ? 'FINAL LAP' : `LAP ${state.lap}`, `+${LAP_TIME_BONUS}s TIME BONUS`, 1.6);
  }

  // Traffic: drive forward, recycle ahead, overtake + collision.
  const playerZ = state.position;
  for (const car of state.traffic) {
    car.z += car.speed * dt;
    if (car.z < playerZ - 600) {
      const fresh = spawnTrafficCar(playerZ + 42000 + rng() * 12000, false);
      car.z = fresh.z;
      car.offset = fresh.offset;
      car.speed = fresh.speed;
      car.color = fresh.color;
      car.glow = fresh.glow;
      car.passed = false;
    }
    const dz = car.z - playerZ;
    if (!car.passed && dz < -100) {
      car.passed = true;
      state.overtakes++;
      state.boost = 1.0;
      showMessage('+' + state.overtakes, 'OVERTAKE!', 0.7);
    }
    if (state.invulnerable <= 0 && Math.abs(dz) < 160 && Math.abs(car.offset - state.playerX) < 0.22) {
      state.speed *= 0.45;
      state.invulnerable = 0.9;
      state.shake = 0.6;
      state.playerX += (state.playerX < car.offset ? -0.25 : 0.25);
      showMessage('CRASH!', 'WATCH THE TRAFFIC', 0.8);
    }
    car.segX = segmentAt(segments, car.z).x;
  }

  sound.update(state.speed / MAX_SPEED, offRoad);
  updateHud();
}

// ---- render ----
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

function frame(now) {
  const dt = Math.min(1 / 30, (now - (frame.last || now)) / 1000 || 0.016);
  frame.last = now;
  if (state.mode === 'racing' || state.mode === 'countdown') update(dt);
  const w = innerWidth;
  const h = innerHeight;
  ctx.save();
  if (state.shake > 0) {
    ctx.translate((Math.random() - 0.5) * state.shake * 14, (Math.random() - 0.5) * state.shake * 10);
  }
  renderGame(ctx, {
    segments,
    position: state.position,
    playerX: state.playerX,
    speed: state.speed,
    speedPercent: state.speed / MAX_SPEED,
    steer: state.steer,
    width: w,
    height: h,
    time: state.time,
    traffic: state.traffic,
    lap: state.lap,
  });
  ctx.restore();
  if (!shot) requestAnimationFrame(frame);
}

// ---- screenshot presets: ?shot=start|race|overtake|finish (&seed=N) ----
function applyShot() {
  resetTraffic();
  el('hud-title').style.display = 'none';
  if (shot === 'start') {
    state.mode = 'racing';
    state.position = 0;
    state.playerX = 0;
    state.speed = 0;
    state.timeLeft = START_TIME;
    state.lap = 1;
    state.overtakes = 0;
    showMessage('GO!', '', 999);
  } else if (shot === 'race') {
    state.mode = 'racing';
    state.position = 1.4 * 60000;
    state.playerX = 0.25;
    state.speed = MAX_SPEED * 0.86;
    state.steer = 0.3;
    state.timeLeft = 52;
    state.lap = 2;
    state.overtakes = 7;
    state.traffic = state.traffic.map((c, i) => ({ ...c, z: state.position + 900 + i * 1700 }));
  } else if (shot === 'overtake') {
    state.mode = 'racing';
    state.position = 1.65 * 60000;
    state.playerX = -0.45;
    state.speed = MAX_SPEED * 0.96;
    state.steer = -0.6;
    state.timeLeft = 41;
    state.lap = 2;
    state.overtakes = 11;
    state.traffic = state.traffic.map((c, i) => ({
      ...c,
      z: state.position + 500 + i * 2600,
      offset: i === 0 ? -0.15 : c.offset,
    }));
  } else if (shot === 'finish') {
    state.mode = 'finished';
    state.position = 3 * 60000 - 400;
    state.playerX = 0.1;
    state.speed = MAX_SPEED * 0.7;
    state.timeLeft = 12;
    state.lap = 3;
    state.overtakes = 18;
    state.totalTime = 148.6;
    showMessage('FINISH!', 'TOTAL TIME 148.6s  ·  18 OVERTAKES', 999);
  }
  for (const car of state.traffic) car.segX = segmentAt(segments, car.z).x;
  updateHud();
  state.time = 9000;
  frame(9000);
}

if (shot) applyShot();
else {
  resetTraffic();
  updateHud();
  requestAnimationFrame(frame);
}
