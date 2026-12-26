// ============================================================================
// SANCTUM OF ASH - Studio-Grade Procedural Web Audio & Acoustic Soundscape Engine
// Zero external audio files — Physical modeling (Karplus-Strong 12-string guitar),
// synthesized stereo convolution reverb, bowed dark strings, living biome
// soundscapes, dynamic boss war-drums, and multi-layered combat/foley SFX.
// ============================================================================
(function (global) {
  'use strict';

  const SOA = (global.SOA = global.SOA || {});

  // --------------------------------------------------------------------------
  // Runtime Audio State & Routing Nodes
  // --------------------------------------------------------------------------
  let ctx = null;
  let masterGain = null;
  let masterComp = null;
  let masterWarmth = null;

  let sfxDryGain = null;
  let sfxRevSend = null;
  let musicBus = null;
  let musicDryGain = null;
  let musicRevSend = null;
  let ambBus = null;

  // Synthesized Stereo Convolution Reverb Bank (crossfaded per biome)
  const reverbBank = Object.create(null); // { town, cathedral, cavern } -> { conv, wetGain }
  let activeReverbKey = 'town';

  // Pre-baked Noise & Waveshaper Buffers
  let whiteBuf = null;
  let pinkBuf = null;
  let brownBuf = null;
  let softClipCurve = null;
  let crunchCurve = null;

  // Karplus-Strong 12-string Acoustic Guitar Sample Cache (lazy per MIDI note)
  const ksCache = Object.create(null);

  // Volume & Mute State (synced with SOA.State.settings if present)
  let muted = false;
  let masterVolume = 0.78;
  let musicVolume = 0.55;
  let sfxVolume = 0.88;
  let initialized = false;

  // Biome, Soundtrack & Boss Tension State
  let currentBiome = null;
  let bossOverride = null; // null = auto-detect SOA.State.bossActive
  let ambNodes = [];
  let ambTimers = [];
  let musicTimer = null;
  let drumTimer = null;
  let musicStep = 0;
  let musicChordIdx = 0;
  let musicBarCount = 0;
  let drumStep = 0;
  let celloVoices = [];

  const lastPlayed = Object.create(null);

  // Per-SFX minimum interval (ms) to avoid phase-stacking distortion
  const THROTTLE_MS = {
    slash: 70,
    hit_flesh: 50,
    hit: 50,
    crit: 75,
    bow: 65,
    arcane: 65,
    lightning: 85,
    fire: 80,
    fireball_cast: 80,
    frost: 80,
    poison: 85,
    coin: 42,
    loot_drop: 75,
    legendary_drop: 240,
    break_prop: 65,
    player_hurt: 135,
    enemy_death: 70,
    dodge: 150,
    shield_block: 75,
    ui_click: 32,
    heavy_hit: 85,
    potion: 130,
    forge: 130,
    chest_open: 170,
    portal: 340,
    boss_roar: 480,
    level_up: 480,
    quest_done: 420,
    equip_metal: 75,
    equip_leather: 75,
    equip_jewel: 75,
    equip_weapon: 75,
    footstep_grass: 210,
    footstep_mud: 210,
    footstep_stone: 195,
    footstep: 200
  };

  // --------------------------------------------------------------------------
  // Utility Helpers
  // --------------------------------------------------------------------------
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function randPitch(base, spread) {
    return base * (1 + (Math.random() * 2 - 1) * (spread || 0.08));
  }

  function randRange(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  function midiToHz(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function createPanner(panVal) {
    const p = clamp(panVal || 0, -1, 1);
    if (ctx && typeof ctx.createStereoPanner === 'function') {
      const node = ctx.createStereoPanner();
      node.pan.value = p;
      return node;
    }
    return ctx.createGain();
  }

  function isBossCurrentlyActive() {
    if (typeof bossOverride === 'boolean') return bossOverride;
    const st = SOA.State;
    if (!st) return false;
    if (st.mode && st.mode !== 'playing') return false;
    if (st.bossActive) return true;
    return false;
  }

  function isAudioPaused() {
    if (muted || !ctx || ctx.state !== 'running') return true;
    if (typeof document !== 'undefined' && document.hidden) return true;
    return false;
  }

  function syncSettingsFromState() {
    const settings = SOA.State && SOA.State.settings;
    if (!settings) return;
    if (typeof settings.masterVolume === 'number' && !isNaN(settings.masterVolume)) {
      masterVolume = clamp(settings.masterVolume, 0, 1);
    }
    if (typeof settings.musicVolume === 'number' && !isNaN(settings.musicVolume)) {
      musicVolume = clamp(settings.musicVolume, 0, 1);
    }
  }

  function applyBusVolumes(immediate) {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const tc = immediate ? 0.01 : 0.05;
    const targetMaster = muted ? 0.0001 : Math.max(0.0001, masterVolume);
    const targetMusic = Math.max(0.0001, musicVolume);
    const targetAmb = Math.max(0.0001, 0.14 + musicVolume * 0.42);

    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(muted ? 0 : targetMaster, now, tc);

    if (musicBus) {
      musicBus.gain.cancelScheduledValues(now);
      musicBus.gain.setTargetAtTime(musicVolume <= 0.001 ? 0 : targetMusic, now, tc);
    }
    if (ambBus) {
      ambBus.gain.cancelScheduledValues(now);
      ambBus.gain.setTargetAtTime(musicVolume <= 0.001 ? 0.06 : targetAmb, now, tc);
    }
    if (sfxDryGain) {
      sfxDryGain.gain.cancelScheduledValues(now);
      sfxDryGain.gain.setTargetAtTime(sfxVolume, now, tc);
    }
  }

  // --------------------------------------------------------------------------
  // Pre-baked Noise & Waveshaper Buffers
  // --------------------------------------------------------------------------
  function createNoiseAndCurves(audioCtx) {
    const sr = audioCtx.sampleRate;
    const len = sr * 3;

    // White noise
    const white = audioCtx.createBuffer(1, len, sr);
    const wd = white.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wd[i] = Math.random() * 2 - 1;
    }

    // Pink noise (Paul Kellet's filter)
    const pink = audioCtx.createBuffer(1, len, sr);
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
      pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.085;
      b6 = w * 0.115926;
    }

    // Brown/Red noise for deep volcanic rumbles, wind gusts, and thunder
    const brown = audioCtx.createBuffer(1, len, sr);
    const bd = brown.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * w) / 1.02;
      bd[i] = clamp(lastOut * 3.4, -1, 1);
    }

    // Soft analog saturation curve
    const n = 512;
    const soft = new Float32Array(n);
    const crunch = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      soft[i] = Math.tanh(x * 1.8);
      crunch[i] = Math.tanh(x * 4.5);
    }

    whiteBuf = white;
    pinkBuf = pink;
    brownBuf = brown;
    softClipCurve = soft;
    crunchCurve = crunch;
  }

  // --------------------------------------------------------------------------
  // Synthesized Stereo Convolution Reverb Impulse Responses
  // --------------------------------------------------------------------------
  function buildImpulseResponse(audioCtx, spec) {
    const sr = audioCtx.sampleRate;
    const length = Math.floor(sr * spec.duration);
    const buf = audioCtx.createBuffer(2, length, sr);
    const chL = buf.getChannelData(0);
    const chR = buf.getChannelData(1);

    // 1. Discrete stereo early reflections (simulating architectural surfaces)
    const erList = spec.earlyReflections || [];
    for (let k = 0; k < erList.length; k++) {
      const er = erList[k];
      const idxL = Math.floor((er.ms / 1000) * sr);
      const idxR = Math.floor(((er.ms + er.itdMs) / 1000) * sr);
      const ampL = er.gain * (1 - Math.max(0, er.pan) * 0.55);
      const ampR = er.gain * (1 - Math.max(0, -er.pan) * 0.55);
      // Softened 5-sample reflection tap to prevent metallic comb ringing
      for (let j = -2; j <= 2; j++) {
        const w = 1 - Math.abs(j) * 0.32;
        if (idxL + j >= 0 && idxL + j < length) chL[idxL + j] += ampL * w * 0.35;
        if (idxR + j >= 0 && idxR + j < length) chR[idxR + j] += ampR * w * 0.35;
      }
    }

    // 2. Dense decorrelated stereo diffuse reverb tail with progressive HF damping
    const preDelaySamples = Math.floor((spec.preDelayMs / 1000) * sr);
    const tau = spec.duration / 6.2; // RT60 decay constant
    let lpL = 0, lpR = 0;
    let modPhaseL = 0, modPhaseR = 1.7;

    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / sr;
      const normT = t / spec.duration;
      // Smooth attack envelope into diffuse field + exponential decay
      const attackEnv = t < 0.045 ? t / 0.045 : 1.0;
      const decayEnv = Math.exp(-t / tau) * attackEnv;

      // Progressive air/stone high-frequency damping as tail decays
      const cutoff = spec.hfStart * Math.pow(spec.hfEnd / spec.hfStart, normT);
      const alpha = clamp((2 * Math.PI * cutoff) / (2 * Math.PI * cutoff + sr), 0.015, 0.92);

      const nL = Math.random() * 2 - 1;
      const nR = Math.random() * 2 - 1;
      lpL += alpha * (nL - lpL);
      lpR += alpha * (nR - lpR);

      // Optional subtle cavern/stone modal body shimmer
      let bodyL = lpL;
      let bodyR = lpR;
      if (spec.modalDepth > 0) {
        modPhaseL += (2 * Math.PI * spec.modalHz) / sr;
        modPhaseR += (2 * Math.PI * (spec.modalHz * 1.07)) / sr;
        bodyL *= 1 + spec.modalDepth * Math.sin(modPhaseL);
        bodyR *= 1 + spec.modalDepth * Math.sin(modPhaseR);
      }

      chL[i] += bodyL * decayEnv * spec.tailGain;
      chR[i] += bodyR * decayEnv * spec.tailGain;
    }

    // 3. Normalize stereo RMS to consistent studio reference level
    let sumSq = 0;
    for (let i = 0; i < length; i++) {
      sumSq += chL[i] * chL[i] + chR[i] * chR[i];
    }
    const rms = Math.sqrt(sumSq / (length * 2)) || 1;
    const scale = (spec.normTarget || 0.14) / rms;
    for (let i = 0; i < length; i++) {
      chL[i] = clamp(chL[i] * scale, -0.95, 0.95);
      chR[i] = clamp(chR[i] * scale, -0.95, 0.95);
    }

    return buf;
  }

  function initReverbBank(audioCtx) {
    const specs = {
      // Open damp courtyard / timber & cobblestone square
      town: {
        duration: 0.85,
        preDelayMs: 11,
        hfStart: 4200,
        hfEnd: 950,
        tailGain: 0.62,
        modalDepth: 0.0,
        modalHz: 180,
        normTarget: 0.11,
        wetLevel: 0.24,
        earlyReflections: [
          { ms: 9, itdMs: 1.4, pan: -0.45, gain: 0.42 },
          { ms: 16, itdMs: -1.8, pan: 0.5, gain: 0.36 },
          { ms: 26, itdMs: 2.1, pan: -0.3, gain: 0.28 },
          { ms: 38, itdMs: -1.6, pan: 0.35, gain: 0.22 },
          { ms: 54, itdMs: 2.5, pan: 0.15, gain: 0.15 }
        ]
      },
      // Vast vaulted gothic stone cathedral (lush 2.45s tail)
      cathedral: {
        duration: 2.45,
        preDelayMs: 24,
        hfStart: 3600,
        hfEnd: 620,
        tailGain: 0.88,
        modalDepth: 0.06,
        modalHz: 146.83,
        normTarget: 0.13,
        wetLevel: 0.40,
        earlyReflections: [
          { ms: 18, itdMs: 2.2, pan: -0.65, gain: 0.44 },
          { ms: 29, itdMs: -2.6, pan: 0.65, gain: 0.40 },
          { ms: 43, itdMs: 3.1, pan: -0.35, gain: 0.35 },
          { ms: 61, itdMs: -2.9, pan: 0.40, gain: 0.30 },
          { ms: 84, itdMs: 3.4, pan: -0.5, gain: 0.24 },
          { ms: 112, itdMs: -3.2, pan: 0.5, gain: 0.20 }
        ]
      },
      // Dark resonant subterranean cavern / catacombs / volcanic depths
      cavern: {
        duration: 1.72,
        preDelayMs: 17,
        hfStart: 2500,
        hfEnd: 420,
        tailGain: 0.82,
        modalDepth: 0.14,
        modalHz: 118,
        normTarget: 0.13,
        wetLevel: 0.35,
        earlyReflections: [
          { ms: 13, itdMs: 2.8, pan: -0.7, gain: 0.46 },
          { ms: 23, itdMs: -2.2, pan: 0.6, gain: 0.42 },
          { ms: 37, itdMs: 3.5, pan: -0.25, gain: 0.33 },
          { ms: 56, itdMs: -3.1, pan: 0.55, gain: 0.26 },
          { ms: 79, itdMs: 2.7, pan: -0.4, gain: 0.18 }
        ]
      }
    };

    Object.keys(specs).forEach(key => {
      const spec = specs[key];
      const conv = audioCtx.createConvolver();
      conv.normalize = false;
      conv.buffer = buildImpulseResponse(audioCtx, spec);

      const wetGain = audioCtx.createGain();
      wetGain.gain.value = key === activeReverbKey ? spec.wetLevel : 0.0001;

      sfxRevSend.connect(conv);
      musicRevSend.connect(conv);
      conv.connect(wetGain);
      wetGain.connect(masterGain);

      reverbBank[key] = { conv, wetGain, targetWet: spec.wetLevel };
    });
  }

  function setReverbSpace(biomeId) {
    const targetKey = biomeId === 'town'
      ? 'town'
      : biomeId === 'cathedral'
        ? 'cathedral'
        : 'cavern';
    activeReverbKey = targetKey;
    if (!ctx) return;
    const now = ctx.currentTime;
    Object.keys(reverbBank).forEach(key => {
      const slot = reverbBank[key];
      if (!slot || !slot.wetGain) return;
      const tgt = key === targetKey ? slot.targetWet : 0.0001;
      slot.wetGain.gain.cancelScheduledValues(now);
      slot.wetGain.gain.setTargetAtTime(tgt, now, 0.38);
    });
  }

  // --------------------------------------------------------------------------
  // AudioContext Bootstrap (Autoplay-Safe)
  // --------------------------------------------------------------------------
  function ensureContext() {
    syncSettingsFromState();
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

      // Studio Master Chain: masterGain -> warm low-shelf -> dynamics compressor -> destination
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : masterVolume;

      masterWarmth = ctx.createBiquadFilter();
      masterWarmth.type = 'lowshelf';
      masterWarmth.frequency.value = 92;
      masterWarmth.gain.value = 1.6;

      masterComp = ctx.createDynamicsCompressor();
      masterComp.threshold.value = -11;
      masterComp.knee.value = 16;
      masterComp.ratio.value = 4.2;
      masterComp.attack.value = 0.004;
      masterComp.release.value = 0.18;

      masterGain.connect(masterWarmth);
      masterWarmth.connect(masterComp);
      masterComp.connect(ctx.destination);

      // SFX Buses (dry + reverb send)
      sfxDryGain = ctx.createGain();
      sfxDryGain.gain.value = sfxVolume;
      sfxDryGain.connect(masterGain);

      sfxRevSend = ctx.createGain();
      sfxRevSend.gain.value = 0.58;

      // Soundtrack Music Bus (dry + lush reverb send)
      musicBus = ctx.createGain();
      musicBus.gain.value = musicVolume;

      musicDryGain = ctx.createGain();
      musicDryGain.gain.value = 0.72;
      musicBus.connect(musicDryGain);
      musicDryGain.connect(masterGain);

      musicRevSend = ctx.createGain();
      musicRevSend.gain.value = 0.72;
      musicBus.connect(musicRevSend);

      // Environmental Ambience Bus
      ambBus = ctx.createGain();
      ambBus.gain.value = 0.14 + musicVolume * 0.42;
      ambBus.connect(masterGain);

      createNoiseAndCurves(ctx);
      initReverbBank(ctx);

      if (currentBiome) {
        setReverbSpace(currentBiome);
        startBiomeAmbience(currentBiome);
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  // --------------------------------------------------------------------------
  // Low-Level Studio Synthesis Primitives
  // --------------------------------------------------------------------------
  function connectSfxDest(node, panVal, revAmount) {
    const panner = createPanner(panVal || 0);
    node.connect(panner);
    panner.connect(sfxDryGain);
    if (revAmount && revAmount > 0 && sfxRevSend) {
      const send = ctx.createGain();
      send.gain.value = revAmount;
      panner.connect(send);
      send.connect(sfxRevSend);
    }
    return panner;
  }

  function playNoiseBurst(t, dur, freq, q, filterType, vol, buffer, freqEnd, opts) {
    const src = ctx.createBufferSource();
    src.buffer = buffer || whiteBuf;
    // Random offset into 3s noise buffer so repeated bursts sound organic
    const maxOffset = Math.max(0.05, src.buffer.duration - dur - 0.1);
    const offset = Math.random() * maxOffset;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType || 'bandpass';
    filter.frequency.setValueAtTime(Math.max(25, freq), t);
    if (freqEnd && freqEnd > 0) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), t + dur);
    }
    filter.Q.value = q || 1.2;

    const gain = ctx.createGain();
    const atk = (opts && opts.attack) || Math.min(0.012, dur * 0.18);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter);
    filter.connect(gain);

    if (opts && opts.dest) {
      const panner = createPanner(opts.pan || 0);
      gain.connect(panner);
      panner.connect(opts.dest);
    } else {
      connectSfxDest(gain, opts && opts.pan, opts && opts.rev);
    }

    src.start(t, offset, dur + 0.04);
  }

  function playTone(t, dur, type, freqStart, freqEnd, vol, attack, opts) {
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    const f0 = Math.max(22, freqStart);
    osc.frequency.setValueAtTime(f0, t);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(22, freqEnd), t + dur);
    }

    const gain = ctx.createGain();
    const atk = Math.max(0.001, attack || 0.006);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    let tailNode = osc;
    if (opts && opts.filterFreq) {
      const flt = ctx.createBiquadFilter();
      flt.type = opts.filterType || 'lowpass';
      flt.frequency.setValueAtTime(Math.max(30, opts.filterFreq), t);
      if (opts.filterEnd) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(30, opts.filterEnd), t + dur);
      }
      flt.Q.value = opts.filterQ || 1.0;
      tailNode.connect(flt);
      tailNode = flt;
    }
    if (opts && opts.drive) {
      const ws = ctx.createWaveShaper();
      ws.curve = opts.drive === 'crunch' ? crunchCurve : softClipCurve;
      ws.oversample = '2x';
      tailNode.connect(ws);
      tailNode = ws;
    }

    tailNode.connect(gain);
    if (opts && opts.dest) {
      const panner = createPanner(opts.pan || 0);
      gain.connect(panner);
      panner.connect(opts.dest);
    } else {
      connectSfxDest(gain, opts && opts.pan, opts && opts.rev);
    }

    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  // --------------------------------------------------------------------------
  // Karplus-Strong Physical 12-String Acoustic Guitar Synthesizer
  // --------------------------------------------------------------------------
  function synthesizePluckedString(sr, freq, durationSec, brightness, pickPos) {
    const len = Math.floor(sr * durationSec);
    const out = new Float32Array(len);

    const period = sr / freq;
    const N = Math.max(2, Math.floor(period));
    const frac = period - N;
    const ringLen = N + 2;
    const ring = new Float32Array(ringLen);

    // 1. Physically-inspired shaped pick excitation (pink-ish noise + pick comb)
    const exc = new Float32Array(N);
    let lp = 0;
    const excCut = clamp(brightness, 0.25, 0.92);
    for (let i = 0; i < N; i++) {
      const w = Math.random() * 2 - 1;
      lp += excCut * (w - lp);
      // Slight rounded pluck envelope across the string span
      const env = Math.sin((Math.PI * i) / N);
      exc[i] = lp * (0.45 + 0.55 * env);
    }

    // Remove DC offset & apply pluck-position comb filter (mimics acoustic bridge distance)
    let mean = 0;
    for (let i = 0; i < N; i++) mean += exc[i];
    mean /= N;
    const pickDelay = Math.max(1, Math.round(N * (pickPos || 0.19)));
    for (let i = 0; i < N; i++) {
      const v0 = exc[i] - mean;
      const v1 = exc[(i + N - pickDelay) % N] - mean;
      ring[i] = (v0 - 0.62 * v1) * 0.95;
    }

    // 2. Frequency-dependent waveguide decay & string stiffness damping
    const targetRT = freq < 160 ? 3.2 : freq < 320 ? 2.6 : 1.9;
    const decay = clamp(Math.pow(0.001, 1 / (freq * targetRT)), 0.986, 0.9992);
    const damp = clamp(0.46 + brightness * 0.34, 0.42, 0.84);

    // Subtle acoustic wooden guitar body 2-pole resonance state (112 Hz & 238 Hz)
    const w1 = (2 * Math.PI * 112) / sr;
    const r1 = 0.992;
    let b1y1 = 0, b1y2 = 0;
    const w2 = (2 * Math.PI * 238) / sr;
    const r2 = 0.988;
    let b2y1 = 0, b2y2 = 0;

    let idx = 0;
    let prevLP = 0;
    const fadeInSamples = Math.min(Math.floor(sr * 0.0025), len);
    const fadeOutSamples = Math.min(Math.floor(sr * 0.08), len);

    for (let i = 0; i < len; i++) {
      const s0 = ring[idx];
      const s1 = ring[(idx + 1) % ringLen];
      // Fractional delay interpolation for spot-on concert tuning
      const delayed = s0 + frac * (s1 - s0);
      // Lowpass string damping filter
      const damped = damp * delayed + (1 - damp) * prevLP;
      prevLP = damped;
      const nextVal = damped * decay;
      ring[idx] = nextVal;
      idx = (idx + 1) % ringLen;

      // Blend subtle hollow dreadnought body resonance
      const res1 = 0.08 * nextVal + 2 * r1 * Math.cos(w1) * b1y1 - r1 * r1 * b1y2;
      b1y2 = b1y1;
      b1y1 = res1;

      const res2 = 0.06 * nextVal + 2 * r2 * Math.cos(w2) * b2y1 - r2 * r2 * b2y2;
      b2y2 = b2y1;
      b2y1 = res2;

      let sample = nextVal * 0.84 + res1 * 0.10 + res2 * 0.08;
      if (i < fadeInSamples) sample *= i / fadeInSamples;
      if (i > len - fadeOutSamples) sample *= (len - i) / fadeOutSamples;
      out[i] = sample;
    }

    return out;
  }

  function getTwelveStringBuffer(midi) {
    const key = Math.round(midi);
    if (ksCache[key]) return ksCache[key];

    const sr = ctx.sampleRate;
    const freq = midiToHz(key);
    const dur = freq < 165 ? 2.5 : freq < 320 ? 2.1 : 1.75;
    const len = Math.floor(sr * dur);

    // Primary bronze wound/plain string
    const primary = synthesizePluckedString(sr, freq, dur, 0.68, 0.19);
    // Paired 12-string course: octave-up shimmer for lower courses (D2..G3), detuned unison for treble
    const isBassCourse = key < 57;
    const sympFreq = isBassCourse ? freq * 2.0028 : freq * 1.0034;
    const sympGain = isBassCourse ? 0.30 : 0.44;
    const symp = synthesizePluckedString(sr, sympFreq, dur, isBassCourse ? 0.78 : 0.62, 0.24);
    const sympDelaySamples = Math.floor(sr * (isBassCourse ? 0.011 : 0.007));

    // Render into lush stereo buffer with natural 12-string spatial separation
    const buf = ctx.createBuffer(2, len, sr);
    const chL = buf.getChannelData(0);
    const chR = buf.getChannelData(1);

    for (let i = 0; i < len; i++) {
      const p = primary[i];
      const s = i >= sympDelaySamples ? symp[i - sympDelaySamples] * sympGain : 0;
      chL[i] = clamp(p * 0.78 + s * 0.44, -0.95, 0.95);
      chR[i] = clamp(p * 0.56 + s * 0.82, -0.95, 0.95);
    }

    ksCache[key] = buf;
    return buf;
  }

  function playTwelveStringNote(midi, t, vel, pan, darkFilterHz) {
    if (!ctx || !musicBus) return;
    const buf = getTwelveStringBuffer(midi);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Tiny organic micro-detune (±3 cents) so repeated plucks feel human-fingered
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * 0.0018;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = darkFilterHz || (2600 + vel * 2400);
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, vel * 0.22), t);

    const panner = createPanner(pan || 0);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(musicBus);

    src.start(t);
    src.stop(t + buf.duration + 0.02);
  }

  function playFretSlide(t, pan, vol) {
    if (!ctx || !musicBus) return;
    playNoiseBurst(t, 0.075, randPitch(2150, 0.14), 5.2, 'bandpass', vol || 0.014, pinkBuf, 1450, {
      dest: musicBus,
      pan: pan || 0,
      attack: 0.018
    });
  }

  // --------------------------------------------------------------------------
  // Bowed Dark Cello / Contrabass Pad Drone
  // --------------------------------------------------------------------------
  function stopCelloPad() {
    if (!ctx) {
      celloVoices = [];
      return;
    }
    const now = ctx.currentTime;
    celloVoices.forEach(v => {
      try {
        if (v.gain && v.gain.gain) {
          v.gain.gain.cancelScheduledValues(now);
          v.gain.gain.setTargetAtTime(0.0001, now, 0.45);
        }
        if (v.oscs) {
          v.oscs.forEach(o => { try { o.stop(now + 1.5); } catch (e) {} });
        }
      } catch (e) {}
    });
    celloVoices = [];
  }

  function startCelloPad(rootHz, level, brightnessHz) {
    if (!ctx || !musicBus) return;
    stopCelloPad();
    const now = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.setTargetAtTime(level || 0.095, now, 1.4);

    // Dual woody cello body formant filters + slow LFO bow pressure sweep
    const bodyLp = ctx.createBiquadFilter();
    bodyLp.type = 'lowpass';
    bodyLp.frequency.value = brightnessHz || 360;
    bodyLp.Q.value = 1.6;

    const formantPeak = ctx.createBiquadFilter();
    formantPeak.type = 'peaking';
    formantPeak.frequency.value = 195;
    formantPeak.Q.value = 2.4;
    formantPeak.gain.value = 5.5;

    // Slow bow expression LFO on filter cutoff
    const bowLfo = ctx.createOscillator();
    bowLfo.type = 'sine';
    bowLfo.frequency.value = 0.11;
    const bowLfoGain = ctx.createGain();
    bowLfoGain.gain.value = 85;
    bowLfo.connect(bowLfoGain);
    bowLfoGain.connect(bodyLp.frequency);

    // Expressive string vibrato LFO (±4 cents)
    const vibLfo = ctx.createOscillator();
    vibLfo.type = 'sine';
    vibLfo.frequency.value = 4.15;
    const vibGain = ctx.createGain();
    vibGain.gain.value = rootHz * 0.0024;
    vibLfo.connect(vibGain);

    // 3 layered bowed oscillators (contrabass sub + 2 detuned cello sawtooths)
    const detunes = [
      { mult: 0.5, type: 'triangle', detune: 0, vol: 0.48 },
      { mult: 1.0, type: 'sawtooth', detune: -5.5, vol: 0.34 },
      { mult: 1.0, type: 'sawtooth', detune: 5.5, vol: 0.34 },
      { mult: 1.5, type: 'triangle', detune: 2.5, vol: 0.16 } // ghostly fifth
    ];

    const oscs = [bowLfo, vibLfo];
    const tunedOscs = [];

    detunes.forEach(d => {
      const osc = ctx.createOscillator();
      osc.type = d.type;
      osc.frequency.value = rootHz * d.mult;
      osc.detune.value = d.detune;
      if (d.mult >= 1.0) vibGain.connect(osc.frequency);

      const g = ctx.createGain();
      g.gain.value = d.vol;
      osc.connect(g);
      g.connect(bodyLp);
      osc.start(now);
      oscs.push(osc);
      tunedOscs.push({ osc, mult: d.mult });
    });

    bowLfo.start(now);
    vibLfo.start(now);

    bodyLp.connect(formantPeak);
    formantPeak.connect(gain);
    gain.connect(musicBus);

    celloVoices.push({ oscs, tunedOscs, gain, bodyLp, vibGain });
  }

  function glideCelloRoot(newRootHz) {
    if (!ctx || !celloVoices.length) return;
    const now = ctx.currentTime;
    celloVoices.forEach(v => {
      if (!v.tunedOscs) return;
      v.tunedOscs.forEach(item => {
        try {
          item.osc.frequency.setTargetAtTime(Math.max(28, newRootHz * item.mult), now, 0.65);
        } catch (e) {}
      });
      if (v.vibGain) {
        try {
          v.vibGain.gain.setTargetAtTime(newRootHz * 0.0024, now, 0.5);
        } catch (e) {}
      }
    });
  }

  // --------------------------------------------------------------------------
  // Interactive Dark-Fantasy Soundtrack Composer (Diablo II Inspired)
  // --------------------------------------------------------------------------
  // MIDI reference: D2=38, Eb2=39, E2=40, F2=41, G2=43, A2=45, Bb2=46, C3=48,
  // D3=50, Eb3=51, E3=52, F3=53, F#3=54, G3=55, A3=57, Bb3=58, C4=60,
  // C#4=61, D4=62, Eb4=63, E4=64, F4=65, G4=67, A4=69
  const SOUNDTRACK_SCORES = {
    // Oakhaven Encampment: Iconic haunting D-minor / Phrygian 12-string fingerpicking
    town: {
      stepMs: 410,
      filterHz: 3400,
      celloLevel: 0.085,
      celloBright: 340,
      chords: [
        // Dm(add9): moody Tristram opening
        { root: 38, notes: [38, 50, 57, 62, 65, 64, 57, 50] },
        // BbMaj7(#11): dark pastoral melancholy
        { root: 46, notes: [46, 53, 58, 62, 64, 62, 58, 53] },
        // Gm9: brooding descent
        { root: 43, notes: [43, 50, 55, 58, 62, 65, 62, 55] },
        // A7(b9): Phrygian tension resolving back to D minor
        { root: 45, notes: [45, 52, 57, 61, 64, 58, 57, 52] },
        // Dm9 (variant with high A sigh)
        { root: 38, notes: [38, 50, 57, 65, 69, 65, 64, 57] },
        // EbMaj7 / D (classic Phrygian bII darkness)
        { root: 39, notes: [39, 51, 55, 58, 62, 65, 62, 55] },
        // C6/9 -> Asus4
        { root: 48, notes: [48, 55, 57, 62, 64, 62, 57, 52] },
        // A7sus4 -> A7 (breathing pause on last 2 steps)
        { root: 45, notes: [45, 52, 57, 62, 61, 57, null, null] }
      ]
    },
    // Ashen Cathedral: Sparse, cavernous D Phrygian / Harmonic Minor echoes
    cathedral: {
      stepMs: 560,
      filterHz: 2550,
      celloLevel: 0.105,
      celloBright: 290,
      chords: [
        { root: 38, notes: [38, 50, 57, null, 62, 65, null, 57] },
        { root: 39, notes: [39, 51, 58, null, 63, 62, null, 55] },
        { root: 38, notes: [38, 50, 57, 61, null, 64, 61, null] },
        { root: 45, notes: [45, 52, 58, null, 57, null, 52, null] }
      ]
    },
    // Bone Catacombs: Eerie subterranean minimalism & tritone whispers
    catacombs: {
      stepMs: 640,
      filterHz: 2100,
      celloLevel: 0.11,
      celloBright: 240,
      chords: [
        { root: 38, notes: [38, null, 50, 56, null, 62, null, null] },
        { root: 39, notes: [39, null, 51, 57, null, null, 63, null] },
        { root: 41, notes: [41, null, 53, 56, null, 60, null, null] },
        { root: 38, notes: [38, 45, null, 51, null, null, 50, null] }
      ]
    },
    // Molten Sanctum: Dark Phrygian dominant tension
    molten: {
      stepMs: 480,
      filterHz: 2350,
      celloLevel: 0.12,
      celloBright: 320,
      chords: [
        { root: 38, notes: [38, 50, 54, 57, null, 62, 57, 51] },
        { root: 39, notes: [39, 51, 55, 58, null, 63, 58, 51] },
        { root: 43, notes: [43, 50, 55, 58, null, 62, 58, 55] },
        { root: 45, notes: [45, 51, 57, 61, null, 57, 51, null] }
      ]
    }
  };

  function startSoundtrack(biomeId) {
    stopSoundtrack();
    const score = SOUNDTRACK_SCORES[biomeId] || SOUNDTRACK_SCORES.town;
    musicStep = 0;
    musicChordIdx = 0;
    musicBarCount = 0;

    // Start dark bowed cello drone locked to opening root
    const initialRootHz = midiToHz(score.chords[0].root + 12); // D2 -> D3 cello register + sub D2
    startCelloPad(initialRootHz, score.celloLevel, score.celloBright);

    // Plucked 12-string arpeggio scheduler with human rubato & phrasing breath
    musicTimer = setInterval(() => {
      if (isAudioPaused() || musicVolume <= 0.005) return;

      const chord = score.chords[musicChordIdx % score.chords.length];
      const note = chord.notes[musicStep];
      const now = ctx.currentTime;

      // Occasional 1-bar quiet contemplation pause between cycles (feels like Diablo II)
      const isRestBar = biomeId !== 'town' && musicBarCount > 0 && musicBarCount % 5 === 4;

      if (musicStep === 0) {
        glideCelloRoot(midiToHz(chord.root + 12));
        if (Math.random() < 0.35 && !isRestBar) {
          playFretSlide(now + 0.02, randRange(-0.25, 0.25), 0.013);
        }
      }

      if (!isRestBar && note !== null && note !== undefined) {
        // Subtle human timing rubato (10–35ms) and musical dynamic phrasing
        const rubato = 0.015 + Math.random() * 0.028;
        const isBass = musicStep === 0;
        const isApex = musicStep === 4;
        const vel = isBass
          ? randRange(0.78, 0.94)
          : isApex
            ? randRange(0.68, 0.85)
            : randRange(0.42, 0.64);
        // Boss fight slightly ducks gentle guitar so war drums & brass dominate
        const bossScale = isBossCurrentlyActive() ? 0.55 : 1.0;
        const pan = clamp(((note - 54) / 20) * 0.42 + randRange(-0.08, 0.08), -0.48, 0.48);

        playTwelveStringNote(note, now + rubato, vel * bossScale, pan, score.filterHz);

        // Occasional delicate upper octave harmonic ornament on quiet town phrases
        if (biomeId === 'town' && isApex && Math.random() < 0.28) {
          playTwelveStringNote(note + 12, now + rubato + 0.18, vel * 0.38 * bossScale, -pan * 0.7, 4200);
        }
      }

      musicStep++;
      if (musicStep >= chord.notes.length) {
        musicStep = 0;
        musicChordIdx = (musicChordIdx + 1) % score.chords.length;
        musicBarCount++;
      }
    }, score.stepMs);

    // Dynamic Boss War-Drums & Low Brass Tension Layer
    drumStep = 0;
    drumTimer = setInterval(() => {
      if (isAudioPaused() || musicVolume <= 0.005) return;
      if (!isBossCurrentlyActive()) {
        drumStep = 0;
        return;
      }
      const now = ctx.currentTime;
      const step = drumStep % 8;

      // Deep cinematic Taiko / War-Drum pattern: BOOM - . - boom - BOOM - . - boom - tick - .
      if (step === 0 || step === 3) {
        const accent = step === 0 ? 1.0 : 0.82;
        playWarDrum(now + 0.01, accent, step === 0 ? 74 : 66);
      } else if (step === 2 || step === 5) {
        playWarDrum(now + 0.01, 0.48, 92);
      } else if (step === 6) {
        // Metallic rim / war-shield tap
        playNoiseBurst(now + 0.01, 0.06, 1350, 2.4, 'bandpass', 0.06, whiteBuf, 520, {
          dest: musicBus,
          pan: randRange(-0.35, 0.35)
        });
      }

      // Ominous low war-brass swell every 16 steps
      if (drumStep % 16 === 0) {
        const hornNotes = [73.42, 77.78, 65.41, 82.41]; // D2, Eb2, C2, E2
        const f = hornNotes[Math.floor(drumStep / 16) % hornNotes.length];
        playDarkBrassSwell(now + 0.02, f, 2.1, 0.14);
      }

      drumStep++;
    }, 310);
  }

  function playWarDrum(t, accent, baseHz) {
    if (!ctx || !musicBus) return;
    // Deep membrane sub-boom
    playTone(t, 0.42, 'sine', randPitch(baseHz, 0.04), 34, 0.28 * accent, 0.004, {
      dest: musicBus,
      pan: randRange(-0.15, 0.15)
    });
    // Taut hide slap transient
    playNoiseBurst(t, 0.085, randPitch(340, 0.12), 1.1, 'lowpass', 0.15 * accent, pinkBuf, 95, {
      dest: musicBus,
      pan: randRange(-0.2, 0.2)
    });
  }

  function playDarkBrassSwell(t, freq, dur, vol) {
    if (!ctx || !musicBus) return;
    const detunes = [-7, 0, 7];
    detunes.forEach((cents, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.detune.value = cents;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(140, t);
      filter.frequency.exponentialRampToValueAtTime(680, t + dur * 0.48);
      filter.frequency.exponentialRampToValueAtTime(170, t + dur);
      filter.Q.value = 1.8;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(vol * 0.36, t + dur * 0.38);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      const panner = createPanner((idx - 1) * 0.32);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(panner);
      panner.connect(musicBus);

      osc.start(t);
      osc.stop(t + dur + 0.06);
    });
  }

  function stopSoundtrack() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (drumTimer) {
      clearInterval(drumTimer);
      drumTimer = null;
    }
    stopCelloPad();
  }

  // --------------------------------------------------------------------------
  // Living Biome Ambience Engine (Wind, Campfire, Anvil, Drips, Magma)
  // --------------------------------------------------------------------------
  function stopAmbience() {
    ambTimers.forEach(id => clearInterval(id));
    ambTimers = [];
    stopSoundtrack();

    if (!ctx) {
      ambNodes = [];
      return;
    }
    const now = ctx.currentTime;
    ambNodes.forEach(node => {
      try {
        if (node.gain && node.gain.gain) {
          node.gain.gain.cancelScheduledValues(now);
          node.gain.gain.setTargetAtTime(0.0001, now, 0.25);
        }
        if (node.osc && node.osc.stop) node.osc.stop(now + 0.9);
        if (node.src && node.src.stop) node.src.stop(now + 0.9);
      } catch (e) {}
    });
    ambNodes = [];
  }

  function addLoopingNoiseLayer(buffer, filterType, freq, q, gainLevel, lfoHz, lfoDepth, panVal) {
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.setTargetAtTime(gainLevel, now, 0.9);

    const panner = createPanner(panVal || 0);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(ambBus);
    src.start(now, Math.random() * 1.5);
    ambNodes.push({ src, gain });

    if (lfoHz && lfoDepth) {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = lfoHz;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = lfoDepth;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start(now);
      ambNodes.push({ osc: lfo });
    }
  }

  function startBiomeAmbience(biomeId) {
    if (!ctx || !ambBus) return;
    stopAmbience();
    setReverbSpace(biomeId);
    const now = ctx.currentTime;

    if (biomeId === 'town') {
      // 1. Gentle breeze rustling through Oakhaven oak canopy (stereo sweeping wind)
      addLoopingNoiseLayer(pinkBuf, 'bandpass', 360, 1.3, 0.18, 0.09, 140, -0.35);
      addLoopingNoiseLayer(pinkBuf, 'bandpass', 480, 1.5, 0.13, 0.065, 165, 0.38);
      // 2. Warm low hearth / campfire air rumble
      addLoopingNoiseLayer(brownBuf, 'lowpass', 135, 0.8, 0.24, 0.22, 28, -0.18);

      // 3. Living campfire crackles & ember pops
      ambTimers.push(setInterval(() => {
        if (isAudioPaused()) return;
        if (Math.random() > 0.52) return;
        const t = ctx.currentTime;
        const pan = randRange(-0.42, 0.08);
        // Crisp wood spark crackle
        playNoiseBurst(t, randRange(0.012, 0.036), randRange(1900, 4400), 3.6, 'bandpass', randRange(0.022, 0.048), whiteBuf, randRange(800, 1400), {
          dest: ambBus,
          pan
        });
        // Occasional tiny soft log pop
        if (Math.random() < 0.24) {
          playTone(t + 0.004, 0.04, 'sine', randRange(160, 290), 75, 0.028, 0.002, {
            dest: ambBus,
            pan
          });
        }
      }, 360));

      // 4. Occasional distant blacksmith anvil chime (echoing gently across courtyard)
      ambTimers.push(setInterval(() => {
        if (isAudioPaused() || Math.random() > 0.32) return;
        const t = ctx.currentTime;
        const pan = 0.55;
        const partials = [[650, 0.55, 0.018], [1240, 0.65, 0.015], [1890, 0.42, 0.010]];
        partials.forEach(([f, d, g]) => {
          playTone(t, d, 'triangle', randPitch(f, 0.025), f * 0.995, g, 0.002, {
            dest: musicRevSend,
            pan
          });
        });
      }, 6200));

    } else if (biomeId === 'cathedral') {
      // 1. Hollow vaulted gothic stone wind gusts
      addLoopingNoiseLayer(pinkBuf, 'bandpass', 260, 3.8, 0.22, 0.075, 115, -0.45);
      addLoopingNoiseLayer(brownBuf, 'lowpass', 120, 0.9, 0.26, 0.05, 30, 0.35);

      // 2. Faint torch sconce crackle + occasional ghostly cathedral chime/stone groan
      ambTimers.push(setInterval(() => {
        if (isAudioPaused()) return;
        const t = ctx.currentTime;
        if (Math.random() < 0.38) {
          playNoiseBurst(t, randRange(0.018, 0.045), randRange(1600, 3200), 2.8, 'bandpass', 0.02, whiteBuf, 850, {
            dest: ambBus,
            pan: randRange(-0.7, 0.7)
          });
        }
        // Distant haunting cathedral bell partial
        if (Math.random() < 0.07) {
          const base = [146.83, 174.61, 220][Math.floor(Math.random() * 3)];
          const pan = randRange(-0.65, 0.65);
          playTone(t, 2.8, 'sine', base, base * 0.997, 0.032, 0.03, { dest: musicRevSend, pan });
          playTone(t, 2.1, 'triangle', base * 2.756, base * 2.75, 0.012, 0.02, { dest: musicRevSend, pan });
        }
      }, 900));

    } else if (biomeId === 'catacombs') {
      // 1. Subterranean crypt wind & resonant cavern hum
      addLoopingNoiseLayer(pinkBuf, 'bandpass', 155, 3.6, 0.28, 0.11, 52, -0.3);
      addLoopingNoiseLayer(brownBuf, 'lowpass', 110, 1.0, 0.28, 0.06, 22, 0.3);

      // Deep subterranean sub-drone
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = 46.25; // F#1 eerie subterranean hum
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.setTargetAtTime(0.11, now, 1.2);
      sub.connect(sg);
      sg.connect(ambBus);
      sub.start(now);
      ambNodes.push({ osc: sub, gain: sg });

      // 2. Echoing cavern water drips (physical pitch-up bubble chirp into cavern reverb)
      ambTimers.push(setInterval(() => {
        if (isAudioPaused() || Math.random() > 0.34) return;
        const t = ctx.currentTime;
        const f0 = randRange(620, 1180);
        const pan = randRange(-0.78, 0.78);
        playTone(t, 0.042, 'sine', f0, f0 * 2.25, randRange(0.028, 0.055), 0.002, {
          dest: musicRevSend,
          pan
        });
        // Subtle second droplet bounce
        if (Math.random() < 0.35) {
          playTone(t + randRange(0.16, 0.32), 0.034, 'sine', f0 * 1.18, f0 * 2.55, 0.024, 0.002, {
            dest: musicRevSend,
            pan: pan * 0.85
          });
        }
      }, 1350));

    } else if (biomeId === 'molten') {
      // 1. Deep volcanic magma pressure rumble
      addLoopingNoiseLayer(brownBuf, 'lowpass', 150, 0.85, 0.44, 0.16, 48, 0);
      addLoopingNoiseLayer(pinkBuf, 'bandpass', 320, 1.8, 0.16, 0.12, 120, 0.4);

      const sub = ctx.createOscillator();
      sub.type = 'triangle';
      sub.frequency.value = 36.71; // D1 volcanic floor
      const subFilt = ctx.createBiquadFilter();
      subFilt.type = 'lowpass';
      subFilt.frequency.value = 85;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.setTargetAtTime(0.16, now, 1.0);
      sub.connect(subFilt);
      subFilt.connect(sg);
      sg.connect(ambBus);
      sub.start(now);
      ambNodes.push({ osc: sub, gain: sg });

      // 2. Viscous lava bubble pops & searing molten ember sparks
      ambTimers.push(setInterval(() => {
        if (isAudioPaused()) return;
        const t = ctx.currentTime;
        const pan = randRange(-0.75, 0.75);
        if (Math.random() < 0.42) {
          // Magma bubble bloop + steam hiss
          const bf = randRange(95, 165);
          playTone(t, 0.09, 'sine', bf, bf * 2.1, 0.05, 0.008, { dest: ambBus, pan });
          playNoiseBurst(t + 0.03, 0.11, randRange(900, 1900), 2.2, 'bandpass', 0.028, pinkBuf, 360, {
            dest: ambBus,
            pan
          });
        }
        if (Math.random() < 0.35) {
          // Bright flying ash ember crackle
          playNoiseBurst(t, 0.026, randRange(2400, 4800), 3.4, 'bandpass', 0.032, whiteBuf, 1100, {
            dest: ambBus,
            pan: -pan
          });
        }
      }, 620));
    }

    // Launch interactive dark-fantasy soundtrack for this biome
    startSoundtrack(biomeId);
  }

  // --------------------------------------------------------------------------
  // Studio-Quality Multi-Layered Combat, Spell & Foley SFX Library
  // --------------------------------------------------------------------------
  const SFX = {
    // Crisp metallic sword swing: air-cut whoosh + subtle blade harmonic zing
    slash(t, v, pan) {
      const p = pan || randRange(-0.18, 0.18);
      playNoiseBurst(t, 0.15, randPitch(1650, 0.16), 1.35, 'bandpass', 0.28 * v, whiteBuf, 340, { pan: p, rev: 0.28 });
      playNoiseBurst(t + 0.015, 0.10, randPitch(3400, 0.14), 2.2, 'highpass', 0.12 * v, whiteBuf, 1100, { pan: p * 1.2, rev: 0.22 });
      playTone(t, 0.10, 'triangle', randPitch(520, 0.14), 165, 0.09 * v, 0.004, { pan: p, rev: 0.2 });
      // Subtle steel shimmer
      playTone(t + 0.01, 0.11, 'sine', randPitch(2650, 0.1), 1920, 0.038 * v, 0.003, { pan: -p * 0.5, rev: 0.35 });
    },

    // Heavy bone-crunching strike / ground slam
    heavy_hit(t, v, pan) {
      const p = pan || randRange(-0.12, 0.12);
      // Sub-bass body drop
      playTone(t, 0.28, 'sine', randPitch(145, 0.1), 34, 0.44 * v, 0.003, { pan: p, rev: 0.35 });
      // Saturated mid crunch
      playTone(t, 0.18, 'sawtooth', randPitch(108, 0.1), 40, 0.18 * v, 0.004, {
        filterFreq: 480, filterEnd: 95, drive: 'soft', pan: p, rev: 0.42
      });
      // Impact crack transient + air thump
      playNoiseBurst(t, 0.055, randPitch(2100, 0.16), 1.2, 'bandpass', 0.26 * v, whiteBuf, 520, { pan: p, rev: 0.45 });
      playNoiseBurst(t + 0.01, 0.22, randPitch(480, 0.14), 0.85, 'lowpass', 0.30 * v, pinkBuf, 95, { pan: -p, rev: 0.5 });
    },

    // Taut bowstring twang + arrow fletching whistle
    bow(t, v, pan) {
      const p = pan || randRange(-0.2, 0.2);
      // Wood limb thump + string twang
      playTone(t, 0.12, 'triangle', randPitch(310, 0.1), 112, 0.20 * v, 0.002, { pan: p, rev: 0.22 });
      playTone(t + 0.005, 0.09, 'sine', randPitch(620, 0.1), 240, 0.09 * v, 0.002, { pan: p, rev: 0.18 });
      // Arrow air whistle
      playNoiseBurst(t + 0.015, 0.13, randPitch(2950, 0.14), 2.8, 'bandpass', 0.20 * v, whiteBuf, 860, { pan: p, rev: 0.32 });
    },

    // Ethereal arcane cast & shimmer
    arcane(t, v, pan) {
      const p = pan || randRange(-0.22, 0.22);
      const f = randPitch(466, 0.09);
      playTone(t, 0.28, 'sine', f, f * 1.62, 0.16 * v, 0.012, { pan: p, rev: 0.58 });
      playTone(t + 0.015, 0.32, 'triangle', f * 1.498, f * 0.94, 0.11 * v, 0.018, { pan: -p, rev: 0.65 });
      playTone(t + 0.03, 0.26, 'sine', f * 2.0, f * 2.5, 0.065 * v, 0.015, { pan: p * 0.5, rev: 0.72 });
      playNoiseBurst(t, 0.22, 2600, 3.2, 'bandpass', 0.10 * v, pinkBuf, 920, { pan: p, rev: 0.55 });
    },

    // High-voltage electric snap + chain crackle + distant thunder rumble
    lightning(t, v, pan) {
      const p = pan || randRange(-0.25, 0.25);
      // Electric arc jagged triple snap
      playNoiseBurst(t, 0.06, randPitch(4200, 0.16), 1.1, 'highpass', 0.32 * v, whiteBuf, 1200, { pan: p, rev: 0.45 });
      playNoiseBurst(t + 0.035, 0.07, randPitch(3400, 0.2), 1.6, 'bandpass', 0.22 * v, whiteBuf, 900, { pan: -p, rev: 0.42 });
      // Sizzling arc sawtooth zap
      playTone(t, 0.11, 'sawtooth', randPitch(1450, 0.18), 165, 0.11 * v, 0.002, {
        drive: 'crunch', filterFreq: 3200, filterEnd: 420, pan: p, rev: 0.38
      });
      // Rolling thunder body
      playNoiseBurst(t + 0.025, 0.46, 380, 0.75, 'lowpass', 0.28 * v, brownBuf, 65, { pan: 0, rev: 0.62 });
    },

    // Deep roaring fireball / flame explosion
    fire(t, v, pan) {
      const p = pan || randRange(-0.18, 0.18);
      // Ignition sub-boom
      playTone(t, 0.28, 'sine', randPitch(128, 0.1), 40, 0.28 * v, 0.006, { pan: p, rev: 0.45 });
      // Roaring flame body
      playNoiseBurst(t, 0.42, randPitch(520, 0.14), 0.85, 'lowpass', 0.36 * v, pinkBuf, 110, { pan: p, rev: 0.48 });
      // Crackling ember burst
      playNoiseBurst(t + 0.02, 0.24, randPitch(1950, 0.18), 2.1, 'bandpass', 0.16 * v, whiteBuf, 680, { pan: -p, rev: 0.35 });
      playNoiseBurst(t + 0.06, 0.14, randPitch(3200, 0.2), 3.0, 'bandpass', 0.09 * v, whiteBuf, 1300, { pan: p * 0.7, rev: 0.30 });
    },

    // Dedicated fireball cast: intense fiery whoosh + crackling ignition flare
    fireball_cast(t, v, pan) {
      const p = pan || randRange(-0.2, 0.2);
      // Rising fiery whoosh
      playNoiseBurst(t, 0.28, randPitch(260, 0.12), 1.3, 'bandpass', 0.28 * v, pinkBuf, 1280, { pan: p, rev: 0.42, attack: 0.035 });
      // Flare crackle
      playNoiseBurst(t + 0.04, 0.18, randPitch(2400, 0.18), 2.4, 'bandpass', 0.15 * v, whiteBuf, 780, { pan: -p * 0.7, rev: 0.36 });
      // Warm flame core pulse
      playTone(t, 0.20, 'triangle', randPitch(140, 0.1), 62, 0.19 * v, 0.01, { pan: p, rev: 0.32 });
    },

    // Crystalline frost formation & icy shatter
    frost(t, v, pan) {
      const p = pan || randRange(-0.22, 0.22);
      const base = randPitch(1340, 0.1);
      // Staggered glass/ice crystal partials
      playTone(t, 0.26, 'sine', base, base * 1.32, 0.12 * v, 0.003, { pan: p, rev: 0.62 });
      playTone(t + 0.018, 0.30, 'sine', base * 1.62, base * 2.08, 0.10 * v, 0.004, { pan: -p, rev: 0.68 });
      playTone(t + 0.036, 0.22, 'triangle', base * 2.45, base * 2.1, 0.065 * v, 0.003, { pan: p * 0.6, rev: 0.65 });
      // Freezing crystalline spray
      playNoiseBurst(t, 0.24, 3800, 2.0, 'highpass', 0.16 * v, whiteBuf, 1600, { pan: p, rev: 0.50 });
    },

    // Corrosive venom sizzle & toxic bubbles
    poison(t, v, pan) {
      const p = pan || randRange(-0.2, 0.2);
      playNoiseBurst(t, 0.30, randPitch(640, 0.15), 3.4, 'bandpass', 0.22 * v, pinkBuf, 220, { pan: p, rev: 0.36 });
      playNoiseBurst(t + 0.02, 0.20, 2800, 2.6, 'highpass', 0.09 * v, whiteBuf, 1200, { pan: -p, rev: 0.25 });
      // Wet toxic bubbles
      playTone(t, 0.11, 'sine', randPitch(240, 0.18), 490, 0.085 * v, 0.01, { pan: p, rev: 0.30 });
      playTone(t + 0.075, 0.13, 'sine', randPitch(330, 0.18), 185, 0.08 * v, 0.01, { pan: -p, rev: 0.30 });
    },

    // Meaty visceral impact
    hit_flesh(t, v, pan) {
      const p = pan || randRange(-0.22, 0.22);
      playTone(t, 0.11, 'sine', randPitch(175, 0.14), 52, 0.28 * v, 0.002, { pan: p, rev: 0.22 });
      playNoiseBurst(t, 0.075, randPitch(780, 0.18), 1.15, 'bandpass', 0.21 * v, pinkBuf, 190, { pan: p, rev: 0.24 });
      playNoiseBurst(t, 0.032, randPitch(2200, 0.2), 1.5, 'bandpass', 0.10 * v, whiteBuf, 650, { pan: -p * 0.6, rev: 0.18 });
    },

    // Alias for generic 'hit'
    hit(t, v, pan) {
      SFX.hit_flesh(t, v, pan);
    },

    // Devastating meaty + metallic critical strike!
    crit(t, v, pan) {
      const p = pan || randRange(-0.15, 0.15);
      // Massive sub-bass slam
      playTone(t, 0.22, 'sine', randPitch(195, 0.09), 42, 0.40 * v, 0.002, { pan: p, rev: 0.42 });
      // Crunchy armor-cleave mid punch
      playTone(t, 0.16, 'sawtooth', randPitch(240, 0.1), 72, 0.16 * v, 0.003, {
        drive: 'soft', filterFreq: 950, filterEnd: 220, pan: p, rev: 0.40
      });
      // Razor steel harmonic ring
      playTone(t, 0.24, 'triangle', randPitch(1040, 0.07), 560, 0.16 * v, 0.003, { pan: -p, rev: 0.55 });
      playTone(t + 0.008, 0.22, 'sine', randPitch(1680, 0.07), 1240, 0.11 * v, 0.002, { pan: p, rev: 0.60 });
      playNoiseBurst(t, 0.12, 2100, 1.3, 'bandpass', 0.22 * v, whiteBuf, 440, { pan: p, rev: 0.45 });
    },

    // Resonant steel-on-steel shield parry / block
    shield_block(t, v, pan) {
      const p = pan || randRange(-0.18, 0.18);
      // Heavy iron shield partials (inharmonic metallic bell)
      const partials = [
        [490, 0.34, 0.20],
        [935, 0.44, 0.17],
        [1520, 0.30, 0.12],
        [2380, 0.22, 0.08]
      ];
      partials.forEach(([f, d, g], i) => {
        const hz = randPitch(f, 0.04);
        playTone(t, d, i === 0 ? 'triangle' : 'sine', hz, hz * 0.985, g * v, 0.002, {
          pan: p + (i % 2 ? 0.12 : -0.12),
          rev: 0.55
        });
      });
      // Wooden shield boss thump + spark transient
      playTone(t, 0.12, 'sine', 165, 58, 0.26 * v, 0.002, { pan: p, rev: 0.25 });
      playNoiseBurst(t, 0.045, 3400, 1.4, 'highpass', 0.20 * v, whiteBuf, 1100, { pan: p, rev: 0.38 });
    },

    // Player taking damage: armored thump + muffled iron rattle
    player_hurt(t, v) {
      playTone(t, 0.20, 'sawtooth', randPitch(135, 0.1), 48, 0.24 * v, 0.003, {
        filterFreq: 420, filterEnd: 95, drive: 'soft', rev: 0.26
      });
      playNoiseBurst(t, 0.15, 420, 0.9, 'lowpass', 0.24 * v, pinkBuf, 110, { rev: 0.28 });
      playTone(t + 0.015, 0.09, 'triangle', randPitch(820, 0.12), 540, 0.07 * v, 0.003, { rev: 0.22 });
    },

    // Enemy death collapse + dark spirit exhale
    enemy_death(t, v, pan) {
      const p = pan || randRange(-0.28, 0.28);
      // Heavy body collapse thud
      playTone(t + 0.04, 0.22, 'sine', randPitch(120, 0.14), 38, 0.24 * v, 0.006, { pan: p, rev: 0.42 });
      // Guttural dying rasp / dark ash dissipation
      playNoiseBurst(t, 0.34, randPitch(620, 0.16), 2.0, 'bandpass', 0.18 * v, pinkBuf, 160, { pan: p, rev: 0.52 });
      playTone(t, 0.28, 'sawtooth', randPitch(185, 0.16), 62, 0.09 * v, 0.012, {
        filterFreq: 380, filterEnd: 110, pan: p, rev: 0.45
      });
    },

    // Agile dodge roll / dash cloak whoosh
    dodge(t, v, pan) {
      const p = pan || 0;
      playNoiseBurst(t, 0.18, 920, 1.2, 'bandpass', 0.22 * v, pinkBuf, 260, { pan: p, rev: 0.24, attack: 0.018 });
      playTone(t, 0.13, 'triangle', 195, 88, 0.09 * v, 0.008, { pan: p, rev: 0.18 });
    },

    // Tactile potion cork pop + bubbling gulp + warm restorative shimmer
    potion(t, v) {
      // Cork pop
      playTone(t, 0.045, 'sine', 280, 640, 0.14 * v, 0.003, { rev: 0.18 });
      // Liquid gulps
      playTone(t + 0.05, 0.11, 'sine', 360, 590, 0.15 * v, 0.01, { rev: 0.22 });
      playTone(t + 0.13, 0.13, 'sine', 460, 710, 0.14 * v, 0.01, { rev: 0.25 });
      // Warm restorative glow chime
      playTone(t + 0.20, 0.34, 'triangle', 587.33, 880, 0.11 * v, 0.025, { rev: 0.55 });
    },

    // Realistic gold coin clink
    coin(t, v, pan) {
      const p = pan || randRange(-0.25, 0.25);
      const f = randPitch(2150, 0.07);
      playTone(t, 0.11, 'sine', f, f * 1.01, 0.11 * v, 0.002, { pan: p, rev: 0.36 });
      playTone(t, 0.09, 'triangle', f * 1.52, f * 1.51, 0.06 * v, 0.002, { pan: p, rev: 0.36 });
      playTone(t + 0.048, 0.18, 'sine', f * 1.335, f * 1.345, 0.12 * v, 0.002, { pan: -p * 0.6, rev: 0.42 });
    },

    // Physical item drop clatter
    loot_drop(t, v, pan) {
      const p = pan || randRange(-0.28, 0.28);
      const f = randPitch(760, 0.12);
      playNoiseBurst(t, 0.055, 1600, 1.8, 'bandpass', 0.10 * v, whiteBuf, 600, { pan: p, rev: 0.32 });
      playTone(t, 0.13, 'triangle', f, f * 0.74, 0.12 * v, 0.003, { pan: p, rev: 0.38 });
      playTone(t + 0.045, 0.18, 'sine', f * 1.498, f * 1.48, 0.095 * v, 0.004, { pan: -p * 0.5, rev: 0.48 });
    },

    // Iconic Diablo-style resonant bronze gong + golden celestial bell beam!
    legendary_drop(t, v) {
      // Deep resonant temple gong
      playTone(t, 2.3, 'sine', 98.0, 73.42, 0.36 * v, 0.008, { rev: 0.75 });
      playTone(t, 1.8, 'triangle', 196.0, 146.83, 0.20 * v, 0.01, { rev: 0.72 });
      playTone(t, 1.5, 'sine', 271.5, 268.0, 0.11 * v, 0.012, { pan: -0.25, rev: 0.78 }); // inharmonic bronze shimmer
      // Soaring golden D-minor/major celestial chime cascade
      const bells = [
        [0.02, 587.33, 1.9, 0.16, -0.22],
        [0.09, 880.00, 2.0, 0.14, 0.24],
        [0.16, 1174.66, 2.2, 0.12, -0.18],
        [0.24, 1479.98, 2.3, 0.09, 0.28],
        [0.32, 1760.00, 2.4, 0.07, 0.0]
      ];
      bells.forEach(([dt, hz, dur, g, pan]) => {
        playTone(t + dt, dur, 'sine', hz, hz * 0.998, g * v, 0.012, { pan, rev: 0.85 });
      });
      playNoiseBurst(t, 0.55, 950, 0.8, 'lowpass', 0.18 * v, pinkBuf, 160, { rev: 0.68 });
    },

    // Heavy oak chest latch + creaking lid + treasure sparkle
    chest_open(t, v) {
      // Iron latch snap
      playNoiseBurst(t, 0.04, 2400, 2.4, 'bandpass', 0.14 * v, whiteBuf, 1100, { rev: 0.32 });
      // Creaking wood hinge
      playTone(t + 0.02, 0.20, 'sawtooth', 148, 86, 0.11 * v, 0.02, {
        filterFreq: 420, filterEnd: 180, rev: 0.35
      });
      playNoiseBurst(t + 0.02, 0.16, 480, 1.8, 'bandpass', 0.14 * v, pinkBuf, 210, { rev: 0.32 });
      // Treasure reveal shimmer
      playTone(t + 0.14, 0.34, 'sine', 587.33, 739.99, 0.12 * v, 0.012, { pan: -0.2, rev: 0.62 });
      playTone(t + 0.22, 0.42, 'sine', 880.0, 1174.66, 0.11 * v, 0.014, { pan: 0.2, rev: 0.68 });
    },

    // Epic gothic brass & cathedral choir chord lift + timpani boom
    level_up(t, v) {
      // Deep timpani foundation
      playTone(t, 0.65, 'sine', 110, 55, 0.30 * v, 0.006, { rev: 0.65 });
      // D-minor -> radiant D-major cathedral brass & choir swell
      const chord = [146.83, 220.0, 293.66, 369.99, 440.0, 587.33];
      chord.forEach((f, idx) => {
        const delay = idx * 0.048;
        const pan = ((idx / (chord.length - 1)) - 0.5) * 0.65;
        playTone(t + delay, 1.75 - delay * 0.35, idx < 3 ? 'sawtooth' : 'triangle', f, f, (0.08 - idx * 0.006) * v, 0.11, {
          filterFreq: idx < 3 ? 620 : 1800,
          filterEnd: idx < 3 ? 1250 : 950,
          pan,
          rev: 0.78
        });
      });
      playTone(t + 0.24, 1.4, 'sine', 880, 1174.66, 0.095 * v, 0.08, { pan: 0, rev: 0.85 });
      playNoiseBurst(t, 0.85, 1300, 1.4, 'bandpass', 0.075 * v, pinkBuf, 420, { rev: 0.72 });
    },

    // Noble gothic harp / 12-string & warm horn flourish
    quest_done(t, v) {
      const midiNotes = [62, 66, 69, 74]; // D4, F#4, A4, D5
      midiNotes.forEach((m, i) => {
        const f = midiToHz(m);
        const dt = i * 0.095;
        const pan = (i - 1.5) * 0.18;
        playTwelveStringNote(m, t + dt, 0.95 * v, pan, 4200);
        playTone(t + dt, 0.72, 'triangle', f, f, 0.11 * v, 0.025, { pan, rev: 0.68 });
        playTone(t + dt, 0.65, 'sine', f * 0.5, f * 0.5, 0.08 * v, 0.03, { pan: -pan * 0.5, rev: 0.58 });
      });
    },

    // Blacksmith hammer-on-anvil strike + hot quench steam hiss
    forge(t, v) {
      const partials = [
        [635, 0.48, 0.19, -0.15],
        [1205, 0.62, 0.17, 0.18],
        [1820, 0.42, 0.13, -0.12],
        [2490, 0.32, 0.095, 0.14],
        [3380, 0.22, 0.055, 0.0]
      ];
      partials.forEach(([f, d, g, pan]) => {
        const p = randPitch(f, 0.035);
        playTone(t, d, 'triangle', p, p * 0.992, g * v, 0.002, { pan, rev: 0.52 });
      });
      playTone(t, 0.10, 'sine', 180, 68, 0.20 * v, 0.002, { rev: 0.25 });
      playNoiseBurst(t, 0.055, 2900, 1.2, 'highpass', 0.20 * v, whiteBuf, 980, { rev: 0.36 });
      // Hot iron quench steam hiss
      playNoiseBurst(t + 0.06, 0.28, 1750, 1.8, 'bandpass', 0.10 * v, pinkBuf, 680, { rev: 0.34, attack: 0.02 });
    },

    // Crisp gothic stone / iron UI chime & click
    ui_click(t, v) {
      playTone(t, 0.048, 'triangle', randPitch(740, 0.04), 380, 0.085 * v, 0.002, { rev: 0.16 });
      playTone(t + 0.006, 0.06, 'sine', randPitch(1480, 0.04), 1320, 0.032 * v, 0.002, { rev: 0.22 });
      playNoiseBurst(t, 0.025, 2100, 2.2, 'highpass', 0.048 * v, whiteBuf, 1050, { rev: 0.10 });
    },

    // Swirling interdimensional portal vortex
    portal(t, v) {
      playTone(t, 0.78, 'sine', 220, 440, 0.15 * v, 0.06, { pan: -0.22, rev: 0.72 });
      playTone(t + 0.05, 0.85, 'triangle', 329.63, 659.25, 0.12 * v, 0.07, { pan: 0.22, rev: 0.78 });
      playTone(t, 0.65, 'sine', 110, 146.83, 0.14 * v, 0.08, { rev: 0.55 });
      playNoiseBurst(t, 0.86, 380, 2.6, 'bandpass', 0.18 * v, pinkBuf, 1650, { rev: 0.72, attack: 0.08 });
    },

    // Earth-shaking demonic boss roar
    boss_roar(t, v) {
      // Sub-bass tectonic bellow
      playTone(t, 1.25, 'sine', 74, 28, 0.40 * v, 0.035, { rev: 0.75 });
      // Distorted guttural vocal sweep
      playTone(t, 1.05, 'sawtooth', 96, 42, 0.30 * v, 0.045, {
        drive: 'crunch', filterFreq: 520, filterEnd: 130, filterQ: 2.6, pan: -0.15, rev: 0.72
      });
      playTone(t + 0.02, 0.98, 'sawtooth', 102, 46, 0.22 * v, 0.055, {
        drive: 'soft', filterFreq: 680, filterEnd: 160, filterQ: 2.2, pan: 0.15, rev: 0.72
      });
      // Breath & rattling stone debris
      playNoiseBurst(t, 1.05, 320, 1.2, 'lowpass', 0.32 * v, pinkBuf, 85, { rev: 0.72 });
      playNoiseBurst(t + 0.06, 0.75, 760, 2.4, 'bandpass', 0.18 * v, whiteBuf, 190, { rev: 0.68 });
    },

    // Splintering barrel / shattering clay urn
    break_prop(t, v, pan) {
      const p = pan || randRange(-0.25, 0.25);
      playNoiseBurst(t, 0.16, randPitch(820, 0.18), 1.0, 'bandpass', 0.25 * v, whiteBuf, 190, { pan: p, rev: 0.38 });
      playNoiseBurst(t + 0.035, 0.12, randPitch(1480, 0.2), 1.5, 'bandpass', 0.16 * v, whiteBuf, 380, { pan: -p, rev: 0.34 });
      playTone(t, 0.11, 'triangle', randPitch(175, 0.14), 64, 0.18 * v, 0.003, { pan: p, rev: 0.28 });
    },

    // ------------------------------------------------------------------------
    // NEW BESPOKE FOLEY SFX (Equipment, Terrain Footsteps)
    // ------------------------------------------------------------------------

    // Crisp steel plate clink + chainmail jingle + leather strap buckle
    equip_metal(t, v) {
      // Heavy steel plate settle
      playTone(t, 0.19, 'triangle', randPitch(780, 0.06), 740, 0.13 * v, 0.002, { pan: -0.12, rev: 0.38 });
      playTone(t, 0.24, 'sine', randPitch(1490, 0.06), 1440, 0.11 * v, 0.002, { pan: 0.14, rev: 0.42 });
      playTone(t + 0.038, 0.15, 'sine', randPitch(2640, 0.08), 2520, 0.075 * v, 0.002, { pan: -0.08, rev: 0.36 });
      // Crisp buckle click + maille brush
      playNoiseBurst(t, 0.045, 3200, 2.2, 'bandpass', 0.13 * v, whiteBuf, 1400, { rev: 0.24 });
      playNoiseBurst(t + 0.055, 0.07, 1950, 2.8, 'bandpass', 0.085 * v, pinkBuf, 820, { rev: 0.22 });
    },

    // Weapon equip (crisp steel draw / sheath click)
    equip_weapon(t, v) {
      playNoiseBurst(t, 0.16, randPitch(2600, 0.1), 2.8, 'bandpass', 0.16 * v, whiteBuf, 4400, { rev: 0.34, attack: 0.025 });
      playTone(t + 0.03, 0.22, 'sine', randPitch(1880, 0.05), 1620, 0.09 * v, 0.004, { rev: 0.45 });
      playTone(t, 0.08, 'triangle', 420, 190, 0.10 * v, 0.003, { rev: 0.22 });
    },

    // Supple leather armor rustle + brass snap fastener
    equip_leather(t, v) {
      // Tactile leather rub
      playNoiseBurst(t, 0.14, randPitch(520, 0.12), 1.4, 'bandpass', 0.20 * v, pinkBuf, 280, { rev: 0.18, attack: 0.02 });
      playNoiseBurst(t + 0.04, 0.10, randPitch(1150, 0.14), 1.9, 'bandpass', 0.11 * v, pinkBuf, 480, { rev: 0.15 });
      // Crisp strap buckle snap
      playTone(t + 0.075, 0.04, 'triangle', randPitch(620, 0.08), 290, 0.10 * v, 0.002, { rev: 0.18 });
      playNoiseBurst(t + 0.075, 0.025, 2400, 2.5, 'highpass', 0.075 * v, whiteBuf, 1100, { rev: 0.14 });
    },

    // Delicate crystalline gemstone & gold jewelry chime
    equip_jewel(t, v) {
      const f = randPitch(1975, 0.06);
      playTone(t, 0.32, 'sine', f, f * 1.005, 0.10 * v, 0.003, { pan: -0.15, rev: 0.58 });
      playTone(t + 0.032, 0.38, 'sine', f * 1.498, f * 1.502, 0.09 * v, 0.003, { pan: 0.18, rev: 0.64 });
      playTone(t + 0.068, 0.42, 'triangle', f * 2.0, f * 1.995, 0.055 * v, 0.004, { pan: 0.0, rev: 0.68 });
      playNoiseBurst(t, 0.03, 4600, 3.0, 'highpass', 0.045 * v, whiteBuf, 2800, { rev: 0.30 });
    },

    // Soft organic grass / foliage brush footstep
    footstep_grass(t, v) {
      const pan = randRange(-0.14, 0.14);
      // Soft leaf/grass rustle
      playNoiseBurst(t, randRange(0.065, 0.095), randPitch(1450, 0.2), 1.3, 'bandpass', 0.068 * v, pinkBuf, 620, {
        pan, rev: 0.08, attack: 0.014
      });
      // Muffled earth heel pad
      playTone(t, 0.048, 'sine', randPitch(115, 0.14), 56, 0.052 * v, 0.006, { pan, rev: 0.05 });
    },

    // Subtle damp earth / mud / gravel crunch footstep
    footstep_mud(t, v) {
      const pan = randRange(-0.14, 0.14);
      // Damp earth/gravel compression
      playNoiseBurst(t, randRange(0.075, 0.11), randPitch(680, 0.18), 1.6, 'bandpass', 0.088 * v, pinkBuf, 240, {
        pan, rev: 0.10, attack: 0.012
      });
      // Subtle wet suction squelch blip
      playTone(t + 0.018, 0.045, 'sine', randPitch(175, 0.16), 285, 0.042 * v, 0.008, { pan, rev: 0.08 });
      playNoiseBurst(t + 0.025, 0.04, randPitch(1900, 0.2), 2.4, 'bandpass', 0.038 * v, whiteBuf, 950, { pan, rev: 0.08 });
    },

    // Crisp reverberant boot heel/sole tap on cobblestone / dungeon stone / bridge
    footstep_stone(t, v) {
      const pan = randRange(-0.14, 0.14);
      // Tight leather-boot-on-stone knock
      playTone(t, 0.045, 'triangle', randPitch(230, 0.12), 92, 0.095 * v, 0.002, { pan, rev: 0.30 });
      // Crisp stone grit click
      playNoiseBurst(t, 0.032, randPitch(1850, 0.18), 2.0, 'bandpass', 0.075 * v, whiteBuf, 720, { pan, rev: 0.34 });
      playNoiseBurst(t + 0.008, 0.04, randPitch(520, 0.15), 1.4, 'lowpass', 0.055 * v, pinkBuf, 180, { pan, rev: 0.26 });
    },

    // Smart auto-terrain footstep alias
    footstep(t, v) {
      if (currentBiome === 'town') {
        SFX.footstep_grass(t, v);
      } else {
        SFX.footstep_stone(t, v);
      }
    }
  };

  // --------------------------------------------------------------------------
  // Public SOA.Audio API (100% Backwards-Compatible + New Studio Controls)
  // --------------------------------------------------------------------------
  SOA.Audio = {
    init() {
      if (initialized) return;
      initialized = true;
      syncSettingsFromState();

      const unlock = () => {
        ensureContext();
      };
      global.addEventListener('pointerdown', unlock, { passive: true });
      global.addEventListener('keydown', unlock, { passive: true });
      global.addEventListener('touchstart', unlock, { passive: true });
    },

    play(sfxName, opts) {
      if (muted) return;
      const fn = SFX[sfxName];
      if (!fn) return;
      const nowMs = (global.performance && typeof global.performance.now === 'function')
        ? global.performance.now()
        : Date.now();
      const minGap = THROTTLE_MS[sfxName] || 50;
      if (lastPlayed[sfxName] && nowMs - lastPlayed[sfxName] < minGap) {
        return;
      }
      if (!ensureContext()) return;
      lastPlayed[sfxName] = nowMs;
      const vol = opts && typeof opts.volume === 'number' ? clamp(opts.volume, 0, 1.5) : 1.0;
      const pan = opts && typeof opts.pan === 'number' ? clamp(opts.pan, -1, 1) : 0;
      try {
        fn(ctx.currentTime, vol, pan);
      } catch (e) {}
    },

    setMuted(bool) {
      muted = !!bool;
      applyBusVolumes(false);
    },

    isMuted() {
      return muted;
    },

    setMasterVolume(v) {
      if (typeof v !== 'number' || isNaN(v)) return;
      masterVolume = clamp(v, 0, 1);
      if (SOA.State && SOA.State.settings) {
        SOA.State.settings.masterVolume = masterVolume;
      }
      applyBusVolumes(false);
    },

    getMasterVolume() {
      return masterVolume;
    },

    setMusicVolume(v) {
      if (typeof v !== 'number' || isNaN(v)) return;
      musicVolume = clamp(v, 0, 1);
      if (SOA.State && SOA.State.settings) {
        SOA.State.settings.musicVolume = musicVolume;
      }
      applyBusVolumes(false);
    },

    getMusicVolume() {
      return musicVolume;
    },

    setSfxVolume(v) {
      if (typeof v !== 'number' || isNaN(v)) return;
      sfxVolume = clamp(v, 0, 1.2);
      applyBusVolumes(false);
    },

    getSfxVolume() {
      return sfxVolume;
    },

    setBossActive(active) {
      bossOverride = active === null || active === undefined ? null : !!active;
    },

    setBiomeAmbience(biomeId) {
      if (!biomeId) return;
      if (biomeId === currentBiome && ctx && ambNodes.length > 0) return;
      currentBiome = biomeId;
      if (ctx) {
        startBiomeAmbience(biomeId);
      }
    }
  };
})(window);
