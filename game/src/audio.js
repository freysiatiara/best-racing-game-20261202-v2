// audio.js — the engine hum and wind, synthesized live with WebAudio.
// No audio files, no network: two oscillators (a low saw + a sub sine) whose
// pitch follows speed, plus filtered noise for wind. Starts on the first
// user gesture, because browsers demand one.

export function createEngineSound() {
  let ctx = null;
  let osc = null;
  let sub = null;
  let gain = null;
  let noiseGain = null;
  let started = false;

  function start() {
    if (started) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      return;
    }
    started = true;
    osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 28;
    gain = ctx.createGain();
    gain.gain.value = 0.0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    sub.start();
    // Wind: a looping noise buffer through a bandpass.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500;
    bp.Q.value = 0.6;
    noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.0;
    noise.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start();
  }

  /** speedPercent 0..1, offRoad true while the car is on the shoulder. */
  function update(speedPercent, offRoad) {
    if (!started || !ctx) return;
    const t = ctx.currentTime;
    const rpm = 50 + speedPercent * 190 + (offRoad ? 14 : 0);
    osc.frequency.setTargetAtTime(rpm, t, 0.06);
    sub.frequency.setTargetAtTime(rpm * 0.5, t, 0.06);
    gain.gain.setTargetAtTime(0.05 + speedPercent * 0.05, t, 0.1);
    noiseGain.gain.setTargetAtTime(speedPercent * speedPercent * 0.05, t, 0.15);
  }

  function stop() {
    if (!started || !ctx) return;
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    noiseGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  }

  return { start, update, stop };
}
