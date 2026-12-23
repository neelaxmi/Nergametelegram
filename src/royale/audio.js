/** Small synthesized sounds, so no audio files are needed. */
export function createAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return { shot() {}, tone() {}, boom() {}, engine() {}, close() {} };
  const ctx = new Ctx(), noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  noise.getChannelData(0).forEach((_, i, d) => (d[i] = Math.random() * 2 - 1));
  function burst(volume, freq, length) {
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), t = ctx.currentTime;
    src.buffer = noise; filter.type = "lowpass"; filter.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t); gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter).connect(gain).connect(ctx.destination); src.start(t, Math.random() * 0.4, length);
  }
  let motor = null;
  return {
    shot(type, distance) { const v = 0.35 / (1 + distance / 18); if (v > 0.015) burst(v, { pistol: 2600, smg: 3200, rifle: 2000, shotgun: 1100, sniper: 1500 }[type], type === "sniper" || type === "shotgun" ? 0.35 : 0.11); },
    boom(distance) { burst(0.8 / (1 + distance / 30), 420, 0.9); },
    tone(freq, length = 0.08) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = freq; g.gain.setValueAtTime(0.12, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length); o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + length); },
    engine(speed) {
      if (speed === null) { motor?.o.stop(); motor = null; return; }
      if (!motor) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sawtooth"; g.gain.value = 0.035; o.connect(g).connect(ctx.destination); o.start(); motor = { o }; }
      motor.o.frequency.value = 45 + Math.abs(speed) * 4;
    },
    close() { ctx.close(); },
  };
}
