/**
 * Synthesized Web Audio Module for TinhMinhLaKey — Acoustic Glass & Marimba Edition
 * Generates organic, tactile, harmonic sounds without any external audio files.
 * Uses Acoustic Glass & Wooden Marimba synthesis based on window.AUDIO_CONFIG.
 */
class SoundEffects {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.tabSoundEnabled = true;
    this._keepAliveSource = null;
    this._keepAliveGain = null;
    this._bindLifecycleListeners();
  }

  _getGlobal() {
    return typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
  }

  _getConfig(key, fallback) {
    const win = this._getGlobal();
    return (win && win.AUDIO_CONFIG && win.AUDIO_CONFIG[key]) || fallback;
  }

  /**
   * Pre-unlock AudioContext on first user gesture and pause keep-alive when tab is hidden.
   */
  _bindLifecycleListeners() {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;

    const unlockEvents = ['pointerdown', 'keydown', 'touchstart'];
    const onFirstGesture = () => {
      if (!this.enabled) return;
      if (typeof document.removeEventListener === 'function') {
        unlockEvents.forEach((evt) => document.removeEventListener(evt, onFirstGesture));
      }
      try {
        this._initContext();
        if (!this.ctx) return;
        if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
          const p = this.ctx.resume();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              if (this.enabled && !document.hidden && this.ctx && (this.ctx.state === 'running' || !this.ctx.state)) {
                this._startKeepAlive();
              }
            }).catch(() => {});
          }
        } else if ((this.ctx.state === 'running' || !this.ctx.state) && !document.hidden) {
          this._startKeepAlive();
        }
      } catch (_) {
        // Ignore
      }
    };

    unlockEvents.forEach((evt) => {
      document.addEventListener(evt, onFirstGesture, { once: true, passive: true });
    });

    const onVisibilityChange = () => {
      try {
        if (document.hidden) {
          this._stopKeepAlive();
          if (this.ctx && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
            const p = this.ctx.suspend();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } else if (this.enabled && this.ctx) {
          if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
            const p = this.ctx.resume();
            if (p && typeof p.then === 'function') {
              p.then(() => {
                if (this.enabled && !document.hidden && this.ctx && (this.ctx.state === 'running' || !this.ctx.state)) {
                  this._startKeepAlive();
                }
              }).catch(() => {});
            }
          } else if (this.ctx.state === 'running' || !this.ctx.state) {
            this._startKeepAlive();
          }
        }
      } catch (_) {
        // Ignore
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  _initContext() {
    if (!this.ctx) {
      const win = this._getGlobal();
      const AudioCtx = win && (win.AudioContext || win.webkitAudioContext);
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx({ latencyHint: 'interactive' });
        } catch (_) {
          try {
            this.ctx = new AudioCtx();
          } catch (__) {
            this.ctx = null;
          }
        }
      }
    }
    return this.ctx;
  }

  /**
   * Maintain a single zero-gain silent source so OS/Bluetooth audio does not sleep between taps.
   */
  _startKeepAlive() {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state && this.ctx.state !== 'running') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this._keepAliveSource) return;

    try {
      const gain = this.ctx.createGain();
      if (gain && gain.gain) gain.gain.value = 0;

      let src = null;
      if (typeof this.ctx.createConstantSource === 'function') {
        src = this.ctx.createConstantSource();
        if (src && src.offset) src.offset.value = 0;
      } else if (typeof this.ctx.createBufferSource === 'function' && typeof this.ctx.createBuffer === 'function') {
        const buf = this.ctx.createBuffer(1, 1, this.ctx.sampleRate || 44100);
        src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
      }

      if (!src) return;
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();

      this._keepAliveSource = src;
      this._keepAliveGain = gain;
    } catch (_) {
      this._stopKeepAlive();
    }
  }

  _stopKeepAlive() {
    const src = this._keepAliveSource;
    const gain = this._keepAliveGain;
    this._keepAliveSource = null;
    this._keepAliveGain = null;

    if (src) {
      try { if (typeof src.stop === 'function') src.stop(); } catch (_) {}
      try { if (typeof src.disconnect === 'function') src.disconnect(); } catch (_) {}
    }
    if (gain) {
      try { if (typeof gain.disconnect === 'function') gain.disconnect(); } catch (_) {}
    }
  }

  /**
   * Invoke fn(ctx, now) once AudioContext is running so scheduled times never use stale suspended currentTime.
   */
  _withReadyContext(fn) {
    try {
      this._initContext();
      if (!this.ctx) return;

      if (this.ctx.state === 'running' || !this.ctx.state) {
        this._startKeepAlive();
        fn(this.ctx, this.ctx.currentTime);
        return;
      }

      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        const p = this.ctx.resume();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            try {
              if (!this.enabled || !this.ctx || this.ctx.state === 'closed') return;
              this._startKeepAlive();
              fn(this.ctx, this.ctx.currentTime);
            } catch (_) {
              // Ignore
            }
          }).catch(() => {});
        }
      }
    } catch (_) {
      // Ignore
    }
  }

  /**
   * Create a low-pass filter to smooth transients and emulate physical acoustic materials.
   */
  _createFilter(cutoff = 2400, ctx = this.ctx) {
    if (!ctx) return null;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.Q.value = 0.8;
    return f;
  }

  _connect(osc, gain, filter, ctx = this.ctx) {
    if (filter) {
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        if (filter) filter.disconnect();
        gain.disconnect();
      } catch (_) {
        // Ignore
      }
    };
  }

  setEnabled(val) {
    this.enabled = !!val;
    if (!this.enabled) {
      this._stopKeepAlive();
    } else if (this.ctx && (this.ctx.state === 'running' || !this.ctx.state)) {
      this._startKeepAlive();
    }
  }

  setTabSoundEnabled(val) {
    this.tabSoundEnabled = !!val;
  }

  /**
   * 1. Soft Tactile Bubble Pop for tab transitions (320Hz -> 580Hz)
   */
  playTabWhoosh() {
    if (!this.enabled || !this.tabSoundEnabled) return;
    const cfg = this._getConfig('tabWhoosh', {
      waveType: 'sine', startFreq: 320, endFreq: 580, duration: 0.065, volume: 0.08
    });
    if (cfg.enabled === false) return;

    this._withReadyContext((ctx, now) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = this._createFilter(3000, ctx);

      osc.type = cfg.waveType || 'sine';
      osc.frequency.setValueAtTime(cfg.startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(cfg.endFreq, now + cfg.duration);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(cfg.volume, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + cfg.duration);

      this._connect(osc, gain, filter, ctx);

      osc.start(now);
      osc.stop(now + cfg.duration + 0.01);

      // Warm acoustic body thud
      const thud = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(140, now);
      thud.frequency.exponentialRampToValueAtTime(80, now + 0.035);
      thudGain.gain.setValueAtTime(cfg.volume * 0.45, now);
      thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
      this._connect(thud, thudGain, null, ctx);
      thud.start(now);
      thud.stop(now + 0.038);
    });
  }

  /**
   * 2. Acoustic Glass Marimba Chord — Correct answer (E5 -> B5 -> E6)
   */
  playCorrect() {
    if (!this.enabled) return;
    const cfg = this._getConfig('correct', {
      waveType: 'sine', notes: [659.25, 987.77, 1318.5], staggerDelay: 0.04, duration: 0.24, volume: 0.12
    });
    if (cfg.enabled === false) return;

    this._withReadyContext((ctx, now) => {
      const notes = cfg.notes || [659.25, 987.77, 1318.5];
      const stagger = typeof cfg.staggerDelay === 'number' ? cfg.staggerDelay : 0.04;
      const duration = cfg.duration || 0.24;

      notes.forEach((freq, idx) => {
        const start = now + idx * stagger;

        // Fundamental sine note
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = this._createFilter(3600, ctx);

        osc.type = cfg.waveType || 'sine';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(cfg.volume, start + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

        this._connect(osc, gain, filter, ctx);
        osc.start(start);
        osc.stop(start + duration + 0.02);

        // Subtly resonant harmonic overtone (triangle at 2x frequency)
        const harm = ctx.createOscillator();
        const harmGain = ctx.createGain();
        harm.type = 'triangle';
        harm.frequency.setValueAtTime(freq * 2, start);

        harmGain.gain.setValueAtTime(0.001, start);
        harmGain.gain.linearRampToValueAtTime(cfg.volume * 0.18, start + 0.002);
        harmGain.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.45);

        this._connect(harm, harmGain, null, ctx);
        harm.start(start);
        harm.stop(start + duration * 0.45 + 0.01);
      });
    });
  }

  /**
   * 3. Wooden Muted Double-Tap — Incorrect answer (220Hz -> 164.8Hz)
   */
  playIncorrect() {
    if (!this.enabled) return;
    const cfg = this._getConfig('incorrect', {
      waveType: 'triangle', notes: [220, 164.81], staggerDelay: 0.055, duration: 0.18, volume: 0.12
    });
    if (cfg.enabled === false) return;

    this._withReadyContext((ctx, now) => {
      const notes = cfg.notes || [220, 164.81];
      const stagger = typeof cfg.staggerDelay === 'number' ? cfg.staggerDelay : 0.055;

      notes.forEach((freq, idx) => {
        const start = now + idx * stagger;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = this._createFilter(900, ctx); // Warm wooden low-pass filter

        osc.type = cfg.waveType || 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.88, start + 0.09);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(cfg.volume, start + 0.002);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.095);

        this._connect(osc, gain, filter, ctx);
        osc.start(start);
        osc.stop(start + 0.10);
      });
    });
  }

  /**
   * 4. Velvet Mechanical Card Snap / Tactile Tap (520Hz -> 960Hz)
   */
  playFlip() {
    if (!this.enabled) return;
    const cfg = this._getConfig('flip', {
      waveType: 'triangle', startFreq: 520, endFreq: 960, duration: 0.042, volume: 0.08
    });
    if (cfg.enabled === false) return;

    this._withReadyContext((ctx, now) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = this._createFilter(1600, ctx);

      osc.type = cfg.waveType || 'triangle';
      osc.frequency.setValueAtTime(cfg.startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(cfg.endFreq, now + cfg.duration);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(cfg.volume, now + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + cfg.duration);

      this._connect(osc, gain, filter, ctx);
      osc.start(now);
      osc.stop(now + cfg.duration + 0.01);
    });
  }

  /**
   * 5. Glass Harp Major 9th Fanfare — Completion celebration
   */
  playFanfare() {
    if (!this.enabled) return;
    const cfg = this._getConfig('fanfare', {
      waveType: 'sine',
      melody: [
        { f: 523.25, t: 0.00, d: 0.22 },
        { f: 659.25, t: 0.07, d: 0.22 },
        { f: 783.99, t: 0.14, d: 0.24 },
        { f: 987.77, t: 0.21, d: 0.26 },
        { f: 1174.66, t: 0.28, d: 0.45 }
      ],
      volume: 0.13
    });
    if (cfg.enabled === false) return;

    this._withReadyContext((ctx, now) => {
      cfg.melody.forEach((note) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = this._createFilter(3200, ctx);

        osc.type = cfg.waveType || 'sine';
        osc.frequency.setValueAtTime(note.f, now + note.t);

        gain.gain.setValueAtTime(0.001, now + note.t);
        gain.gain.linearRampToValueAtTime(cfg.volume, now + note.t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + note.t + note.d);

        this._connect(osc, gain, filter, ctx);
        osc.start(now + note.t);
        osc.stop(now + note.t + note.d + 0.02);
      });
    });
  }

  /**
   * 6. Glass Harp Arpeggio Major 9th — Perfect score chime
   */
  playBatteryCharged() {
    if (!this.enabled) return;
    const cfg = this._getConfig('batteryCharged', {
      waveType: 'sine',
      notes: [523.25, 659.25, 783.99, 987.77, 1174.66],
      staggerDelay: 0.06,
      duration: 0.45,
      volume: 0.13
    });
    if (cfg.enabled === false) return;

    this._withReadyContext((ctx, now) => {
      const notes = cfg.notes || [523.25, 659.25, 783.99, 987.77, 1174.66];
      const stagger = typeof cfg.staggerDelay === 'number' ? cfg.staggerDelay : 0.06;
      const duration = cfg.duration || 0.45;

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = this._createFilter(3200, ctx);

        osc.type = cfg.waveType || 'sine';
        const start = now + idx * stagger;
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(cfg.volume, start + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

        this._connect(osc, gain, filter, ctx);
        osc.start(start);
        osc.stop(start + duration + 0.02);
      });
    });
  }
}

const sounds = new SoundEffects();
