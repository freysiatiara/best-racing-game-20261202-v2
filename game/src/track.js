// track.js — the NEON FREEWAY road: segments, curves, laps, traffic slots.
// One lap is a closed loop of LAP_SEGMENTS segments; the curve profile repeats
// every lap, so each lap drives the same city freeway: a downtown straight, a
// tight right-hander, a long neon sweeper, a chicane, then the home straight.

export const SEGMENT_LENGTH = 200;
export const ROAD_WIDTH = 2000;
export const LANES = 3;
export const RUMBLE_LENGTH = 3;
export const LAP_SEGMENTS = 300;
export const TOTAL_LAPS = 3;
export const LAP_LENGTH = LAP_SEGMENTS * SEGMENT_LENGTH;

// [segments, curve] runs. Curve is the road's bend per segment: 0 straight,
// positive bends right, negative bends left. Values are small on purpose —
// the freeway flows, it never snaps.
const CURVE_RUNS = [
  [40, 0],      // downtown straight — launch
  [30, 2],      // gentle right, past the towers
  [20, 0],      // short straight
  [35, -4],     // tight left-hander (brake here)
  [25, 0],      // recovery straight
  [45, 3],      // long neon sweeper right
  [20, 0],      // straight
  [15, -2],     // chicane left
  [15, 2],      // chicane right
  [20, 0],      // straight
  [35, -3],     // long left sweeper
  [30, 0],      // home straight — finish gantry lives here
];

// Neon roadside furniture, one entry per segment index (0 = none).
// kind: 'pole' (neon light pole), 'board' (billboard), 'tower' (lit tower block).
// side: -1 left of the road, +1 right of the road.
const ROADSIDE = [
  [6, 'pole', -1], [6, 'pole', 1],
  [14, 'board', 1], [22, 'pole', -1], [22, 'pole', 1],
  [30, 'tower', -1], [38, 'pole', 1],
  [46, 'board', -1], [54, 'pole', -1], [54, 'pole', 1],
  [62, 'tower', 1], [70, 'pole', -1],
  [78, 'board', 1], [86, 'pole', 1], [86, 'pole', -1],
  [94, 'tower', -1], [102, 'pole', 1],
  [110, 'board', -1], [118, 'pole', -1], [118, 'pole', 1],
  [126, 'tower', 1], [134, 'pole', -1],
  [142, 'board', 1], [150, 'pole', 1], [150, 'pole', -1],
  [158, 'tower', -1], [166, 'pole', 1],
  [174, 'board', -1], [182, 'pole', -1], [182, 'pole', 1],
  [190, 'tower', 1], [198, 'pole', 1],
  [206, 'board', 1], [214, 'pole', -1], [214, 'pole', 1],
  [222, 'tower', -1], [230, 'pole', 1],
  [238, 'board', -1], [246, 'pole', 1], [246, 'pole', -1],
  [254, 'tower', 1], [262, 'pole', -1],
  [270, 'board', 1], [278, 'pole', 1], [278, 'pole', -1],
  [286, 'tower', -1], [294, 'pole', 1],
];

const BILLBOARDS = ['NEON', 'TURBO', 'MIDNIGHT', 'VELOCITY', 'FREEWAY', 'OUTRUN'];

// The freeway is built as a long ribbon: TOTAL_SEGMENTS segments whose curve
// profile repeats every lap, so every lap drives the same city freeway. The
// road never has to close in world space — the camera rides the road centre,
// so the drift of the accumulated centre line is invisible to the driver.
export const TOTAL_SEGMENTS = LAP_SEGMENTS * 4;

/** Build the freeway: TOTAL_SEGMENTS segments from the curve profile. */
export function buildFreeway() {
  const segments = [];
  let curve = 0;
  let runIndex = 0;
  let runLeft = CURVE_RUNS[0][0];
  for (let n = 0; n < TOTAL_SEGMENTS; n++) {
    if (runLeft <= 0) {
      runIndex = (runIndex + 1) % CURVE_RUNS.length;
      runLeft = CURVE_RUNS[runIndex][0];
    }
    curve = CURVE_RUNS[runIndex][1];
    runLeft--;
    segments.push({
      index: n,
      curve,
      // world x of the road centre at this segment; filled by accumulateRoad.
      x: 0,
      roadside: [],
      cars: [],
      // fog + clip helpers, filled per frame by the renderer.
      clip: 0,
      fog: 0,
    });
  }
  // Accumulate the road centre x from the curves (classic pseudo-3D trick).
  let x = 0;
  let dx = 0;
  for (let n = 0; n < TOTAL_SEGMENTS; n++) {
    segments[n].x = x;
    dx += segments[n].curve;
    x += dx;
  }
  // Attach roadside furniture. The pattern repeats every lap.
  for (const [at, kind, side] of ROADSIDE) {
    const seg = segments[at % LAP_SEGMENTS];
    const board = kind === 'board'
      ? BILLBOARDS[(at / 8 | 0) % BILLBOARDS.length]
      : '';
    seg.roadside.push({ kind, side, board });
  }
  // Repeat the furniture on later laps so the roadside never goes bare.
  for (let lap = 1; lap < 4; lap++) {
    for (const [at, kind, side] of ROADSIDE) {
      const seg = segments[lap * LAP_SEGMENTS + (at % LAP_SEGMENTS)];
      if (!seg) continue;
      const board = kind === 'board'
        ? BILLBOARDS[((at + lap * 3) / 8 | 0) % BILLBOARDS.length]
        : '';
      seg.roadside.push({ kind, side, board });
    }
  }
  return segments;
}

/** Segment index for a distance along the track (absolute, no wrapping). */
export function segmentAt(segments, distance) {
  const idx = Math.floor(distance / SEGMENT_LENGTH);
  return segments[Math.min(idx, segments.length - 1)];
}

/** Lap number (1-based) for a total distance travelled. */
export function lapOf(distance) {
  return Math.floor(distance / LAP_LENGTH) + 1;
}

/** Distance already covered inside the current lap (0..LAP_LENGTH). */
export function distanceInLap(distance) {
  return ((distance % LAP_LENGTH) + LAP_LENGTH) % LAP_LENGTH;
}

/** True when the player just crossed the start/finish gantry this frame. */
export function crossedFinishLine(prevDistance, nextDistance) {
  return Math.floor(prevDistance / LAP_LENGTH) !== Math.floor(nextDistance / LAP_LENGTH);
}
