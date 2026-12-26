// ============================================================================
// SANCTUM OF ASH - Procedural Web Audio Synthesizer & Biome Ambience
// Zero external audio files — crisp SFX with pitch randomization & throttling
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});

  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let ambGain = null;
  let noiseBuf = null;
  let pinkBuf = null;
  let muted = false;
  let initialized = false;
  let currentBiome = null;
  let ambNodes = [];
  let ambTimer = null;

  const lastPlayed = Object.create(null);

  const THROTTLE_MS = {
    slash: 75,
    hit_flesh: 55,
    crit: 80,
    bow: 70,
    arcane: 70,
    lightning: 90,
    fire: 85,
    frost: 85,
    poison: 90,
    coin: 45,
    loot_drop: 80,
    legendary_drop: 220,
    break_prop: 70,
    player_hurt: 140,
    dodge: 160,
    ui_click: 35,
    heavy_hit: 90,
    potion: 140,
    forge: 140,
    chest_open: 180,
    portal: 350,
    boss_roar: 500,
    level_up: 500,
    quest_done: 450
  };

  function createNoiseBuffers(audioCtx) {
    const len = audioCtx.sampleRate * 2;
    const white = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const wd = white.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wd[i] = Math.random() * 2 - 1;
    }

    const pink = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const pd = pink.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.08;
      b6 = w * 0.115926;
    }
    noiseBuf = white;
    pinkBuf = pink;
  }

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return true;
    }
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.72;
      masterGain.connect(ctx.destination);

      sfxGain = ctx.createGain();
      sfxGain.gain.value = 0.78;
      sfxGain.connect(masterGain);

      ambGain = ctx.createGain();
      ambGain.gain.value = 0.24;
      ambGain.connect(masterGain);

      createNoiseBuffers(ctx);
      if (currentBiome) {
        startBiomeAmbience(currentBiome);
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function randPitch(base, spread) {
    return base * (1 + (Math.random() * 2 - 1) * (spread || 0.08));
  }

  function playNoiseBurst(t, dur, freq, q, filterType, vol, buffer, freqEnd) {
    const src = ctx.createBufferSource();
    src.buffer = buffer || noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType || 'bandpass';
    filter.frequency.setValueAtTime(Math.max(40, freq), t);
    if (freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
    }
    filter.Q.value = q || 1.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + Math.min(0.015, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(sfxGain);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  function playTone(t, dur, type, freqStart, freqEnd, vol, attack) {
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(Math.max(25, freqStart), t);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), t + dur);
    }
    const gain = ctx.createGain();
    const atk = attack || 0.008;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(gain);
    gain.connect(sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }

  const SFX = {
    slash(t, v) {
      playNoiseBurst(t, 0.14, randPitch(1350, 0.18), 1.4, 'bandpass', 0.28 * v, noiseBuf, 320);
      playTone(t, 0.09, 'triangle', randPitch(420, 0.14), 140, 0.09 * v, 0.005);
    },

    heavy_hit(t, v) {
      playTone(t, 0.22, 'sine', randPitch(135, 0.12), 38, 0.42 * v, 0.004);
      playTone(t, 0.14, 'sawtooth', randPitch(95, 0.1), 42, 0.16 * v, 0.005);
      playNoiseBurst(t, 0.16, randPitch(520, 0.15), 0.9, 'lowpass', 0.28 * v, noiseBuf, 120);
    },

    bow(t, v) {
      playTone(t, 0.10, 'triangle', randPitch(290, 0.12), 115, 0.18 * v, 0.003);
      playNoiseBurst(t, 0.11, randPitch(2400, 0.15), 2.1, 'bandpass', 0.20 * v, noiseBuf, 780);
    },

    arcane(t, v) {
      const f = randPitch(480, 0.1);
      playTone(t, 0.24, 'sine', f, f * 1.65, 0.16 * v, 0.012);
      playTone(t, 0.26, 'triangle', f * 1.5, f * 0.9, 0.11 * v, 0.018);
      playNoiseBurst(t, 0.18, 2200, 3.0, 'bandpass', 0.08 * v, pinkBuf, 950);
    },

    lightning(t, v) {
      playNoiseBurst(t, 0.09, randPitch(3200, 0.15), 1.0, 'highpass', 0.30 * v, noiseBuf, 800);
      playNoiseBurst(t + 0.02, 0.38, 420, 0.7, 'lowpass', 0.24 * v, pinkBuf, 80);
      playTone(t, 0.11, 'sawtooth', randPitch(1200, 0.2), 180, 0.10 * v, 0.002);
    },

    fire(t, v) {
      playNoiseBurst(t, 0.36, randPitch(380, 0.14), 0.85, 'lowpass', 0.34 * v, pinkBuf, 110);
      playNoiseBurst(t + 0.03, 0.22, randPitch(1450, 0.2), 1.8, 'bandpass', 0.14 * v, noiseBuf, 600);
      playTone(t, 0.24, 'sine', 120, 48, 0.18 * v, 0.01);
    },

    frost(t, v) {
      const base = randPitch(1280, 0.12);
      playTone(t, 0.24, 'sine', base, base * 1.35, 0.12 * v, 0.005);
      playTone(t + 0.02, 0.28, 'sine', base * 1.5, base * 2.0, 0.09 * v, 0.006);
      playNoiseBurst(t, 0.22, 3400, 2.2, 'highpass', 0.14 * v, noiseBuf, 1400);
    },

    poison(t, v) {
      playNoiseBurst(t, 0.28, randPitch(520, 0.15), 3.6, 'bandpass', 0.22 * v, pinkBuf, 210);
      playTone(t, 0.14, 'sine', randPitch(260, 0.2), 420, 0.08 * v, 0.015);
      playTone(t + 0.08, 0.15, 'sine', randPitch(320, 0.2), 190, 0.08 * v, 0.01);
    },

    hit_flesh(t, v) {
      playTone(t, 0.10, 'sine', randPitch(165, 0.16), 55, 0.26 * v, 0.003);
      playNoiseBurst(t, 0.08, randPitch(650, 0.2), 1.1, 'bandpass', 0.19 * v, noiseBuf, 180);
    },

    crit(t, v) {
      playTone(t, 0.18, 'sine', randPitch(180, 0.1), 46, 0.36 * v, 0.003);
      playTone(t, 0.20, 'triangle', randPitch(980, 0.08), 520, 0.16 * v, 0.004);
      playTone(t, 0.16, 'sine', randPitch(1560, 0.08), 1120, 0.11 * v, 0.003);
      playNoiseBurst(t, 0.11, 1800, 1.4, 'bandpass', 0.20 * v, noiseBuf, 420);
    },

    player_hurt(t, v) {
      playTone(t, 0.18, 'sawtooth', randPitch(130, 0.1), 52, 0.24 * v, 0.004);
      playNoiseBurst(t, 0.14, 380, 0.9, 'lowpass', 0.22 * v, pinkBuf, 120);
    },

    dodge(t, v) {
      playNoiseBurst(t, 0.16, 850, 1.2, 'bandpass', 0.22 * v, pinkBuf, 280);
      playTone(t, 0.12, 'triangle', 190, 95, 0.09 * v, 0.008);
    },

    potion(t, v) {
      playTone(t, 0.12, 'sine', 340, 560, 0.16 * v, 0.01);
      playTone(t + 0.07, 0.14, 'sine', 450, 680, 0.15 * v, 0.01);
      playTone(t + 0.14, 0.26, 'triangle', 660, 880, 0.12 * v, 0.02);
    },

    coin(t, v) {
      const f = randPitch(1680, 0.07);
      playTone(t, 0.09, 'sine', f, f * 1.02, 0.11 * v, 0.003);
      playTone(t + 0.045, 0.16, 'sine', f * 1.33, f * 1.35, 0.12 * v, 0.003);
    },

    loot_drop(t, v) {
      const f = randPitch(720, 0.12);
      playTone(t, 0.12, 'triangle', f, f * 0.72, 0.12 * v, 0.004);
      playTone(t + 0.04, 0.16, 'sine', f * 1.48, f * 1.45, 0.09 * v, 0.005);
    },

    legendary_drop(t, v) {
      // Dramatic Diablo-style resonant deep gong + celestial harmonic bell chime
      playTone(t, 1.9, 'sine', 98, 72, 0.34 * v, 0.01);
      playTone(t, 1.5, 'triangle', 196, 147, 0.18 * v, 0.012);
      playTone(t + 0.02, 1.7, 'sine', 587.33, 587.33, 0.17 * v, 0.015);
      playTone(t + 0.09, 1.8, 'sine', 880, 880, 0.14 * v, 0.015);
      playTone(t + 0.17, 2.0, 'sine', 1174.66, 1174.66, 0.11 * v, 0.02);
      playTone(t + 0.25, 2.1, 'triangle', 1760, 1740, 0.07 * v, 0.02);
      playNoiseBurst(t, 0.45, 900, 0.8, 'lowpass', 0.16 * v, pinkBuf, 180);
    },

    chest_open(t, v) {
      playTone(t, 0.16, 'sawtooth', 145, 92, 0.12 * v, 0.02);
      playNoiseBurst(t, 0.14, 480, 1.6, 'bandpass', 0.16 * v, noiseBuf, 220);
      playTone(t + 0.12, 0.28, 'sine', 523.25, 659.25, 0.12 * v, 0.012);
      playTone(t + 0.20, 0.34, 'sine', 783.99, 1046.5, 0.11 * v, 0.012);
    },

    level_up(t, v) {
      // Epic dark-fantasy brass / choir D-minor -> D-major lift chord
      const chord = [146.83, 220.0, 293.66, 369.99, 440.0, 587.33];
      chord.forEach((f, idx) => {
        const delay = idx * 0.045;
        playTone(t + delay, 1.45 - delay * 0.4, idx < 3 ? 'sawtooth' : 'triangle', f, f, (0.075 - idx * 0.006) * v, 0.09);
      });
      playTone(t + 0.22, 1.1, 'sine', 880, 1174.66, 0.09 * v, 0.08);
      playNoiseBurst(t, 0.8, 1200, 1.5, 'bandpass', 0.07 * v, pinkBuf, 420);
    },

    quest_done(t, v) {
      const notes = [293.66, 369.99, 440.0, 587.33];
      notes.forEach((f, i) => {
        playTone(t + i * 0.09, 0.65, 'triangle', f, f, 0.15 * v, 0.02);
        playTone(t + i * 0.09, 0.55, 'sine', f * 0.5, f * 0.5, 0.09 * v, 0.02);
      });
    },

    forge(t, v) {
      // Metallic anvil clang (inharmonic partials) + brief steam hiss
      const partials = [
        [620, 0.42, 0.18],
        [1185, 0.55, 0.16],
        [1790, 0.38, 0.12],
        [2440, 0.28, 0.09]
      ];
      partials.forEach(([f, d, g]) => {
        const p = randPitch(f, 0.04);
        playTone(t, d, 'triangle', p, p * 0.992, g * v, 0.002);
      });
      playNoiseBurst(t, 0.06, 2600, 1.2, 'highpass', 0.18 * v, noiseBuf, 900);
      playNoiseBurst(t + 0.05, 0.22, 1600, 2.2, 'bandpass', 0.08 * v, pinkBuf, 700);
    },

    ui_click(t, v) {
      playTone(t, 0.045, 'triangle', randPitch(680, 0.05), 340, 0.08 * v, 0.002);
      playNoiseBurst(t, 0.03, 1800, 2.0, 'highpass', 0.05 * v, noiseBuf, 900);
    },

    portal(t, v) {
      playTone(t, 0.65, 'sine', 220, 440, 0.14 * v, 0.05);
      playTone(t + 0.05, 0.72, 'triangle', 329.63, 659.25, 0.11 * v, 0.06);
      playNoiseBurst(t, 0.75, 420, 2.4, 'bandpass', 0.16 * v, pinkBuf, 1400);
    },

    boss_roar(t, v) {
      playTone(t, 0.95, 'sawtooth', 92, 42, 0.28 * v, 0.04);
      playTone(t, 1.1, 'sine', 68, 30, 0.36 * v, 0.03);
      playNoiseBurst(t, 0.95, 290, 1.1, 'lowpass', 0.30 * v, pinkBuf, 90);
      playNoiseBurst(t + 0.05, 0.65, 620, 2.2, 'bandpass', 0.15 * v, noiseBuf, 180);
    },

    break_prop(t, v) {
      playNoiseBurst(t, 0.15, randPitch(760, 0.2), 1.0, 'bandpass', 0.24 * v, noiseBuf, 180);
      playNoiseBurst(t + 0.04, 0.11, randPitch(1250, 0.2), 1.4, 'bandpass', 0.14 * v, noiseBuf, 340);
      playTone(t, 0.10, 'triangle', randPitch(160, 0.15), 65, 0.16 * v, 0.004);
    }
  };

  function stopAmbience() {
    if (ambTimer) {
      clearInterval(ambTimer);
      ambTimer = null;
    }
    if (!ctx) {
      ambNodes = [];
      return;
    }
    const now = ctx.currentTime;
    ambNodes.forEach(node => {
      try {
        if (node.gain && node.gain.gain) {
          node.gain.gain.cancelScheduledValues(now);
          node.gain.gain.setTargetAtTime(0.0001, now, 0.15);
        }
        if (node.osc && node.osc.stop) {
          node.osc.stop(now + 0.65);
        }
        if (node.src && node.src.stop) {
          node.src.stop(now + 0.65);
        }
      } catch (e) {}
    });
    ambNodes = [];
  }

  function startBiomeAmbience(biomeId) {
    if (!ctx || !ambGain) return;
    stopAmbience();
    const now = ctx.currentTime;

    if (biomeId === 'town') {
      // Gentle warm wind + subtle distant campfire crackles
      const src = ctx.createBufferSource();
      src.buffer = pinkBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.setTargetAtTime(0.28, now, 0.6);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ambGain);
      src.start(now);
      ambNodes.push({ src, gain });

      ambTimer = setInterval(() => {
        if (!ctx || muted || Math.random() > 0.45) return;
        const t = ctx.currentTime;
        playNoiseBurst(t, 0.03 + Math.random() * 0.04, 1800 + Math.random() * 1400, 3.0, 'bandpass', 0.025, noiseBuf, 900);
      }, 650);
    } else if (biomeId === 'cathedral') {
      // Eerie low cathedral minor drone (D1 + A1 + F2 faint)
      const freqs = [55, 82.41, 130.81];
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = i === 0 ? 140 : 210;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.setTargetAtTime(i === 0 ? 0.16 : 0.055, now, 0.9);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ambGain);
        osc.start(now);
        ambNodes.push({ osc, gain });
      });
    } else if (biomeId === 'catacombs') {
      // Creepy low crypt hum + slow resonant drift
      const src = ctx.createBufferSource();
      src.buffer = pinkBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 145;
      filter.Q.value = 3.2;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.12;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 48;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.setTargetAtTime(0.32, now, 0.9);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ambGain);
      src.start(now);
      lfo.start(now);
      ambNodes.push({ src, gain }, { osc: lfo });

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = 46.25;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.setTargetAtTime(0.14, now, 1.0);
      sub.connect(sg);
      sg.connect(ambGain);
      sub.start(now);
      ambNodes.push({ osc: sub, gain: sg });
    } else if (biomeId === 'molten') {
      // Deep volcanic magma rumble
      const src = ctx.createBufferSource();
      src.buffer = pinkBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 190;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.setTargetAtTime(0.46, now, 0.8);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ambGain);
      src.start(now);
      ambNodes.push({ src, gain });

      const sub = ctx.createOscillator();
      sub.type = 'triangle';
      sub.frequency.value = 38;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.setTargetAtTime(0.16, now, 0.9);
      sub.connect(sg);
      sg.connect(ambGain);
      sub.start(now);
      ambNodes.push({ osc: sub, gain: sg });
    }
  }

  SOA.Audio = {
    init() {
      if (initialized) return;
      initialized = true;
      const unlock = () => {
        ensureContext();
      };
      global.addEventListener('pointerdown', unlock, { passive: true });
      global.addEventListener('keydown', unlock, { passive: true });
    },

    play(sfxName, opts) {
      if (muted) return;
      const fn = SFX[sfxName];
      if (!fn) return;
      const nowMs = performance.now();
      const minGap = THROTTLE_MS[sfxName] || 50;
      if (lastPlayed[sfxName] && nowMs - lastPlayed[sfxName] < minGap) {
        return;
      }
      if (!ensureContext()) return;
      lastPlayed[sfxName] = nowMs;
      const vol = opts && typeof opts.volume === 'number' ? opts.volume : 1.0;
      try {
        fn(ctx.currentTime, vol);
      } catch (e) {}
    },

    setMuted(bool) {
      muted = !!bool;
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.04);
      }
    },

    isMuted() {
      return muted;
    },

    setBiomeAmbience(biomeId) {
      if (biomeId === currentBiome) return;
      currentBiome = biomeId;
      if (ctx) {
        startBiomeAmbience(biomeId);
      }
    }
  };
})(window);
