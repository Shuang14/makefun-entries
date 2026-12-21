// Procedural WebAudio soundscape: piston engine, prop wash, slipstream wind, chimes & alerts.
// Starts cleanly on first key press or pointer click with zero external audio assets.

export function createAudio() {
  let ctx = null;
  let started = false;
  let muted = false;

  let masterGain = null;
  let engOsc1 = null;
  let engOsc2 = null;
  let engFilter = null;
  let engGain = null;

  let windSource = null;
  let windFilter = null;
  let windGain = null;

  let warnTimer = 0;

  function ensureStarted() {
    if (started) {
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.28;
      masterGain.connect(ctx.destination);

      // Piston engine dual-oscillator drone through warm low-pass filter
      engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 180;
      engFilter.Q.value = 2.2;

      engGain = ctx.createGain();
      engGain.gain.value = 0.0;

      engOsc1 = ctx.createOscillator();
      engOsc1.type = 'sawtooth';
      engOsc1.frequency.value = 46;

      engOsc2 = ctx.createOscillator();
      engOsc2.type = 'triangle';
      engOsc2.frequency.value = 92;

      engOsc1.connect(engFilter);
      engOsc2.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(masterGain);
      engOsc1.start();
      engOsc2.start();

      // Slipstream wind noise loop
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.06 * white) / 1.06;
        data[i] = lastOut * 2.5;
      }

      windSource = ctx.createBufferSource();
      windSource.buffer = noiseBuf;
      windSource.loop = true;

      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.9;

      windGain = ctx.createGain();
      windGain.gain.value = 0.0;

      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(masterGain);
      windSource.start();

      started = true;
    } catch {
      ctx = null;
      started = false;
    }
  }

  function update(plane, activeFlight, dt) {
    if (!started || !ctx || muted) return;
    const now = ctx.currentTime;

    if (!activeFlight || plane.crashed) {
      engGain.gain.setTargetAtTime(0.0, now, 0.08);
      windGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    const rpm = plane.rpm;
    const baseFreq = 36 + rpm * 68;
    engOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    engOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.05);
    engFilter.frequency.setTargetAtTime(130 + rpm * 380, now, 0.06);
    const eLevel = plane.fuel > 0 ? 0.14 + rpm * 0.24 : 0.01;
    engGain.gain.setTargetAtTime(eLevel, now, 0.06);

    const spdFrac = Math.min(1.4, plane.speedKts / 125);
    windFilter.frequency.setTargetAtTime(280 + spdFrac * 780, now, 0.07);
    windGain.gain.setTargetAtTime(spdFrac * spdFrac * 0.26, now, 0.07);

    // Stall horn / low fuel warning pulse
    if (plane.stalling || (plane.lowFuel && plane.fuel > 0)) {
      warnTimer -= dt;
      if (warnTimer <= 0) {
        playTone(plane.stalling ? 920 : 620, plane.stalling ? 0.11 : 0.09, 'square', 0.12);
        warnTimer = plane.stalling ? 0.22 : 0.95;
      }
    } else {
      warnTimer = 0;
    }
  }

  function playTone(freq, dur, type = 'sine', vol = 0.22, delay = 0) {
    if (!started || !ctx || muted) return;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch {
      // Ignore audio scheduling glitches
    }
  }

  function playChime(root = 587) {
    playTone(root, 0.22, 'triangle', 0.26, 0);
    playTone(root * 1.25, 0.26, 'triangle', 0.24, 0.07);
    playTone(root * 1.5, 0.36, 'sine', 0.22, 0.14);
  }

  function playTouchdown(hard = false) {
    playTone(hard ? 115 : 190, hard ? 0.24 : 0.13, 'sawtooth', hard ? 0.3 : 0.16, 0);
  }

  function playCrash() {
    playTone(88, 0.45, 'sawtooth', 0.38, 0);
    playTone(62, 0.55, 'square', 0.28, 0.04);
  }

  return {
    ensureStarted,
    update,
    playChime,
    playTouchdown,
    playCrash,
    toggleMute() {
      muted = !muted;
      if (masterGain && ctx) {
        masterGain.gain.setValueAtTime(muted ? 0 : 0.28, ctx.currentTime);
      }
      return muted;
    },
  };
}
