// ============================================================
// synth.js — Motor de audio Web Audio con planificador look-ahead
// Sintetizador sencillo y agradable (triangle + sub sine + filtro)
// ============================================================

export class Synth {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.playing = false;
    this.speed = 1;        // multiplicador de velocidad de reproducción
    this.loop = false;
    this.volume = 0.8;
    this.tpq = 480;
    this.tempos = [{ tick: 0, bpm: 120 }];
    this.notes = [];       // [{start,end,pitch,vel,trackIndex}] ordenadas por start
    this.endTick = 0;
    this.pausedTick = 0;
    this.voices = [];
    this.map = null;
    this.timer = null;
    this.endTimer = null;
    this.onStop = null;    // callback cuando termina solo
  }

  ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.comp);
      this.comp.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  setSong(notes, tempos, tpq, endTick) {
    this.notes = notes;
    this.tempos = tempos.length ? tempos : [{ tick: 0, bpm: 120 }];
    this.tpq = tpq;
    this.endTick = endTick;
    this.buildMap();
    if (this.playing) {
      const at = Math.min(this.position(), endTick);
      this.hardRestart(at);
    }
  }

  // mapa tempo: segmentos {tick0, sec0, spt(sec/tick), endTick}
  buildMap() {
    const ts = [...this.tempos].sort((a, b) => a.tick - b.tick);
    if (!ts.length || ts[0].tick > 0) ts.unshift({ tick: 0, bpm: 120 });
    const segs = [];
    let sec = 0;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      const spt = 60 / (Math.max(1, t.bpm) * this.tpq);
      const seg = { tick0: t.tick, sec0: sec, spt, endTick: Infinity };
      if (i > 0) segs[i - 1].endTick = t.tick;
      segs.push(seg);
      if (i < ts.length - 1) sec += (ts[i + 1].tick - t.tick) * spt;
    }
    this.map = segs;
  }

  tickToSec(tick) {
    const m = this.map || [{ tick0: 0, sec0: 0, spt: 0.125, endTick: Infinity }];
    for (const g of m) {
      if (tick < g.endTick) return g.sec0 + (tick - g.tick0) * g.spt;
    }
    const g = m[m.length - 1];
    return g.sec0 + (tick - g.tick0) * g.spt;
  }

  secToTick(sec) {
    const m = this.map || [{ tick0: 0, sec0: 0, spt: 0.125, endTick: Infinity }];
    for (const g of m) {
      const endSec = g.sec0 + (g.endTick - g.tick0) * g.spt;
      if (sec < endSec || g.endTick === Infinity) {
        return g.tick0 + (sec - g.sec0) / g.spt;
      }
    }
    const g = m[m.length - 1];
    return g.tick0 + (sec - g.sec0) / g.spt;
  }

  realAt(musicalSec) { return this.startReal + (musicalSec - this.startMusical) / this.speed; }

  play(fromTick) {
    const ctx = this.ensureCtx();
    this.stopVoices();
    clearTimeout(this.endTimer); this.endTimer = null;
    this.buildMap();
    const at = Math.max(0, Math.min(fromTick ?? 0, Math.max(0, this.endTick)));
    this.startTick = at;
    this.startMusical = this.tickToSec(at);
    this.startReal = ctx.currentTime + 0.08;
    this.idx = 0;
    while (this.idx < this.notes.length && this.notes[this.idx].end <= at) this.idx++;
    this.playing = true;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  schedule() {
    if (!this.playing) return;
    const ctx = this.ctx;
    const horizon = ctx.currentTime + 0.18;
    let guard = 0;
    while (guard++ < 10000) {
      if (this.idx >= this.notes.length) {
        if (this.loop && this.endTick > 0) {
          // reinicio transparente del bucle
          const wrapReal = this.realAt(this.tickToSec(this.endTick));
          if (wrapReal > horizon) break;
          this.startReal = wrapReal;
          this.startMusical = 0;
          this.startTick = 0;
          this.idx = 0;
          continue;
        }
        if (!this.endTimer && this.endTick > 0) {
          const endReal = this.realAt(this.tickToSec(this.endTick));
          this.endTimer = setTimeout(() => {
            this.playing = false;
            this.pausedTick = 0;
            clearInterval(this.timer);
            if (this.onStop) this.onStop();
          }, Math.max(0, (endReal - ctx.currentTime) * 1000 + 120));
        }
        break;
      }
      const n = this.notes[this.idx];
      if (n.end <= this.startTick) { this.idx++; continue; }
      const s = Math.max(n.start, this.startTick);
      const rStart = this.realAt(this.tickToSec(s));
      if (rStart > horizon) break;
      const durSec = (this.tickToSec(n.end) - this.tickToSec(s)) / this.speed;
      this.voice(n.pitch, n.vel, rStart, durSec);
      this.idx++;
    }
  }

  position() {
    if (!this.playing) return this.pausedTick;
    const now = this.ctx ? this.ctx.currentTime : 0;
    const sec = this.startMusical + (now - this.startReal) * this.speed;
    return Math.max(0, this.secToTick(Math.max(0, sec)));
  }

  pause() {
    if (!this.playing) return;
    const at = Math.min(this.position(), this.endTick);
    this.stopAt(at);
  }

  stop() { this.stopAt(0); }

  stopAt(at) {
    clearInterval(this.timer); this.timer = null;
    clearTimeout(this.endTimer); this.endTimer = null;
    this.stopVoices();
    this.playing = false;
    this.pausedTick = Math.max(0, at);
  }

  seek(tick) {
    const t = Math.max(0, Math.min(tick, Math.max(0, this.endTick)));
    if (this.playing) this.play(t);
    else this.pausedTick = t;
  }

  hardRestart(at) { if (this.playing) this.play(at); }

  stopVoices() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      try {
        v.g.gain.cancelScheduledValues(now);
        v.g.gain.setTargetAtTime(0.0001, now, 0.02);
        v.o1.stop(now + 0.1);
        v.o2.stop(now + 0.1);
      } catch (e) { /* ya detenida */ }
    }
    this.voices.length = 0;
  }

  voice(pitch, vel, when, dur) {
    const ctx = this.ctx;
    const t = Math.max(when, ctx.currentTime);
    const d = Math.max(0.05, dur);
    const f = 440 * Math.pow(2, (pitch - 69) / 12);
    const g = ctx.createGain();
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = Math.min(9000, 900 + vel * 48);
    flt.Q.value = 0.4;
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f / 2;
    const g2 = ctx.createGain();
    g2.gain.value = 0.3;
    o2.connect(g2); g2.connect(flt);
    o1.connect(flt); flt.connect(g); g.connect(this.master);
    const peak = 0.20 * (vel / 127) + 0.015;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.55), t + Math.min(0.25, d * 0.5 + 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.14);
    o1.start(t); o2.start(t);
    const end = t + d + 0.16;
    o1.stop(end); o2.stop(end);
    this.voices.push({ o1, o2, g, end });
    // limpieza periódica de voces terminadas
    if (this.voices.length > 64) {
      this.voices = this.voices.filter(v => v.end > ctx.currentTime);
    }
  }

  // nota corta para previsualizar al crear/editar
  preview(pitch, vel = 100) {
    const ctx = this.ensureCtx();
    this.voice(pitch, vel, ctx.currentTime, 0.22);
  }
}
