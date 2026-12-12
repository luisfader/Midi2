// ============================================================
// pianoroll.js — Editor piano roll sobre <canvas>
// Interacción:
//   · Herramienta lápiz: crear/mover/redimensionar notas
//   · Herramienta selección: marquee + mover selección
//   · Herramienta borrador: eliminar al arrastrar
//   · Clic derecho: borrar nota · Rueda: scroll · Ctrl+rueda: zoom H · Alt+rueda: zoom V
//   · Carril inferior: editar velocidad arrastrando
// ============================================================

import { isBlackKey, noteName, songEndTick } from './midi.js';

export const KEYS_W = 76;
export const RULER_H = 30;
export const VEL_H = 92;
const MIN_ROW = 7, MAX_ROW = 44;
const MIN_PPB = 8, MAX_PPB = 340;
const FONT = "'Inter','Segoe UI',system-ui,sans-serif";

export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function rr(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export class PianoRoll {
  constructor(canvas, app) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.app = app;
    this.pxPerBeat = 64;
    this.rowH = 14;
    this.scrollX = 0;
    this.scrollY = (127 - 76) * 14;
    this.tool = 'draw';
    this.snapBeats = 0.25; // 1/16
    this.selection = new Set();
    this.playheadTick = 0;
    this.drag = null;
    this.marquee = null;
    this.lastDur = 0;
    this.lastVel = 100;
    this.clipboard = null;

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement);
    this.resize();
    this.bind();
  }

  // ---------- geometría ----------
  get song() { return this.app.song; }
  get tpq() { return this.song ? this.song.ticksPerQuarter : 480; }
  get pxPerTick() { return this.pxPerBeat / this.tpq; }
  get gridW() { return this.w - KEYS_W; }
  get gridH() { return this.h - RULER_H - VEL_H; }
  get activeTrack() {
    if (!this.song) return null;
    return this.song.tracks[this.app.activeTrackIndex] || null;
  }

  resize() {
    const r = this.c.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.w = Math.max(240, Math.floor(r.width));
    this.h = Math.max(200, Math.floor(r.height));
    this.c.width = Math.floor(this.w * dpr);
    this.c.height = Math.floor(this.h * dpr);
    this.c.style.width = this.w + 'px';
    this.c.style.height = this.h + 'px';
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.clampScroll();
  }

  snapTicks() { return this.snapBeats * this.tpq; }
  snapTick(t) { const s = this.snapTicks(); return s ? Math.round(t / s) * s : Math.round(t); }

  tickToX(t) { return t * this.pxPerTick + KEYS_W - this.scrollX; }
  xToTick(x) { return (x - KEYS_W + this.scrollX) / this.pxPerTick; }
  pitchToY(p) { return RULER_H + (127 - p) * this.rowH - this.scrollY; }
  yToPitch(y) { return 127 - Math.floor((y - RULER_H + this.scrollY) / this.rowH); }

  clampScroll() {
    const end = this.song ? songEndTick(this.song) : 8 * 480;
    const contentW = (end + 2 * this.tpq * 4) * this.pxPerTick;
    this.scrollX = clamp(this.scrollX, 0, Math.max(0, contentW - this.gridW));
    const contentH = 128 * this.rowH;
    this.scrollY = clamp(this.scrollY, 0, Math.max(0, contentH - this.gridH));
  }

  pos(e) {
    const r = this.c.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---------- eventos ----------
  bind() {
    const c = this.c;
    c.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* sin captura */ }
      this.onDown(e);
    });
    c.addEventListener('pointermove', e => this.onMove(e));
    const up = e => {
      try { c.releasePointerCapture(e.pointerId); } catch (err) { /* ok */ }
      this.onUp(e);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    c.addEventListener('contextmenu', e => e.preventDefault());
  }

  onWheel(e) {
    e.preventDefault();
    const { x, y } = this.pos(e);
    if (e.ctrlKey || e.metaKey) {
      this.zoomH(e.deltaY < 0 ? 1.15 : 1 / 1.15, x);
    } else if (e.altKey) {
      this.zoomV(e.deltaY < 0 ? 1.12 : 1 / 1.12, y);
    } else if (e.shiftKey) {
      this.scrollX += (e.deltaX || e.deltaY);
    } else {
      this.scrollX += e.deltaX;
      this.scrollY += e.deltaY;
    }
    this.clampScroll();
    this.draw();
  }

  zoomH(f, ax) {
    const at = this.xToTick(ax);
    this.pxPerBeat = clamp(this.pxPerBeat * f, MIN_PPB, MAX_PPB);
    this.scrollX = at * this.pxPerTick - (ax - KEYS_W);
    this.clampScroll();
  }
  zoomV(f, ay) {
    const ap = this.yToPitch(ay);
    this.rowH = clamp(this.rowH * f, MIN_ROW, MAX_ROW);
    this.scrollY = (127 - ap) * this.rowH - (ay - RULER_H);
    this.clampScroll();
  }

  onDown(e) {
    const { x, y } = this.pos(e);
    if (!this.song) return;

    if (y < RULER_H && x >= KEYS_W) {           // regla: mover cabezal
      this.drag = { mode: 'seek' };
      this.app.seek(Math.max(0, this.snapTick(this.xToTick(x))));
      this.draw();
      return;
    }
    if (x < KEYS_W && y >= RULER_H && y < RULER_H + this.gridH) { // teclado: previsualizar
      const p = this.yToPitch(y);
      if (p >= 0 && p <= 127) this.app.preview(p);
      return;
    }
    if (y >= RULER_H + this.gridH) {            // carril de velocidad
      if (e.button === 0) this.velDown(x, y);
      return;
    }
    if (x < KEYS_W) return;

    // zona de la rejilla
    const t = this.xToTick(x);
    const pitch = this.yToPitch(y);
    const trk = this.activeTrack;
    if (!trk) return;

    if (e.button === 1) { // botón central: panear
      this.drag = { mode: 'pan', lastX: x, lastY: y };
      return;
    }
    if (e.button === 2) { // clic derecho: borrar
      const hit = this.hitNote(x, y);
      if (hit) this.deleteNotes([hit.note]);
      return;
    }
    if (e.button !== 0) return;

    const hit = this.hitNote(x, y);

    if (this.tool === 'erase') {
      if (hit) this.deleteNotes([hit.note]);
      this.drag = { mode: 'erase' };
      return;
    }

    if (hit) {
      this.app.pushUndo();
      const edge = hit.w > 12 && (x - hit.x > hit.w - 8);
      if (!this.selection.has(hit.note)) {
        if (!(e.shiftKey && this.tool === 'select')) this.selection.clear();
        this.selection.add(hit.note);
      }
      const items = [...this.selection].map(n => ({ note: n, origStart: n.start, origEnd: n.end, origPitch: n.pitch, origVel: n.vel }));
      this.drag = {
        mode: edge ? 'resize' : 'move',
        grab: hit.note, origGrabStart: hit.note.start,
        downTick: t, downPitch: pitch, items, moved: false,
      };
      this.app.preview(hit.note.pitch, hit.note.vel);
    } else if (this.tool === 'select') {
      if (!e.shiftKey) this.selection.clear();
      this.marquee = { x1: x, y1: y, x2: x, y2: y };
      this.drag = { mode: 'marquee', downX: x, downY: y };
    } else { // crear nota (lárpiz)
      this.app.pushUndo();
      const start = Math.max(0, this.snapTick(t));
      const dur = this.lastDur || Math.max(1, this.snapTicks() || Math.round(this.tpq / 4));
      const note = { pitch: clamp(pitch, 0, 127), start, end: start + dur, vel: this.lastVel };
      trk.notes.push(note);
      this.selection.clear();
      this.selection.add(note);
      this.drag = { mode: 'create', note, moved: false };
      this.app.preview(pitch, note.vel);
    }
    this.draw();
  }

  onMove(e) {
    const { x, y } = this.pos(e);
    if (!this.drag) { this.updateCursor(x, y); return; }
    const d = this.drag;
    switch (d.mode) {
      case 'pan':
        this.scrollX -= x - d.lastX;
        this.scrollY -= y - d.lastY;
        d.lastX = x; d.lastY = y;
        this.clampScroll();
        break;
      case 'seek':
        this.app.seek(Math.max(0, this.snapTick(this.xToTick(x))));
        break;
      case 'create': {
        const minDur = Math.max(1, Math.round(this.snapTicks() || this.tpq / 8));
        d.note.end = Math.max(d.note.start + minDur, this.snapTick(this.xToTick(x)));
        d.moved = true;
        break;
      }
      case 'resize': {
        // estira el final de la nota (y de toda la selección) con imán de rejilla
        const grab = d.items.find(it => it.note === d.grab);
        const origEnd = grab ? grab.origEnd : d.grab.end;
        const dtEnd = Math.round(this.snapTick(this.xToTick(x))) - origEnd;
        for (const it of d.items) {
          it.note.end = Math.max(it.note.start + 1, it.origEnd + dtEnd);
        }
        d.moved = true;
        break;
      }
      case 'move': {
        const deltaRaw = this.xToTick(x) - d.downTick;
        const anchorNew = this.snapTick(d.origGrabStart + deltaRaw);
        const dt = anchorNew - d.origGrabStart;
        const dp = this.yToPitch(y) - d.downPitch;
        for (const it of d.items) {
          it.note.start = Math.max(0, it.origStart + dt);
          it.note.end = Math.max(it.note.start + 1, it.origEnd + dt);
          it.note.pitch = clamp(it.origPitch + dp, 0, 127);
        }
        d.moved = true;
        break;
      }
      case 'marquee':
        this.marquee = { x1: d.downX, y1: d.downY, x2: x, y2: y };
        this.applyMarquee();
        break;
      case 'erase': {
        const hit = this.hitNote(x, y);
        if (hit) this.deleteNotes([hit.note]);
        break;
      }
      case 'vel':
        this.velApply(y);
        break;
    }
    this.draw();
  }

  onUp() {
    const d = this.drag;
    this.drag = null;
    if (!d) { this.draw(); return; }
    if (d.mode === 'create') {
      this.lastDur = d.note.end - d.note.start;
      this.app.markDirty();
    } else if ((d.mode === 'move' || d.mode === 'resize') && d.moved) {
      this.app.markDirty();
    } else if (d.mode === 'vel') {
      this.app.markDirty();
    } else if (d.mode === 'marquee') {
      this.marquee = null;
    }
    this.draw();
  }

  updateCursor(x, y) {
    let cur = 'default';
    if (y < RULER_H && x >= KEYS_W) cur = 'pointer';
    else if (x < KEYS_W && y >= RULER_H) cur = 'pointer';
    else if (y >= RULER_H + this.gridH) cur = 'ns-resize';
    else if (x >= KEYS_W) {
      if (this.tool === 'erase') cur = 'cell';
      else {
        const hit = this.hitNote(x, y);
        if (hit) cur = (hit.w > 12 && x - hit.x > hit.w - 8) ? 'ew-resize' : 'grab';
        else cur = this.tool === 'draw' ? 'cell' : 'crosshair';
      }
    }
    this.c.style.cursor = cur;
  }

  hitNote(x, y) {
    const trk = this.activeTrack;
    if (!trk) return null;
    const t = this.xToTick(x);
    for (let i = trk.notes.length - 1; i >= 0; i--) {
      const n = trk.notes[i];
      const nx = this.tickToX(n.start);
      const nw = Math.max(2, (n.end - n.start) * this.pxPerTick);
      if (x < nx || x > nx + nw) continue;
      const ny = this.pitchToY(n.pitch);
      if (y >= ny && y < ny + this.rowH - 1) {
        return { note: n, x: nx, y: ny, w: nw };
      }
    }
    return null;
  }

  applyMarquee() {
    const m = this.marquee;
    if (!m) return;
    const trk = this.activeTrack;
    if (!trk) return;
    const x1 = Math.min(m.x1, m.x2), x2 = Math.max(m.x1, m.x2);
    const y1 = Math.min(m.y1, m.y2), y2 = Math.max(m.y1, m.y2);
    const t0 = this.xToTick(x1), t1 = this.xToTick(x2);
    const pLow = this.yToPitch(y2), pHigh = this.yToPitch(y1);
    this.selection.clear();
    for (const n of trk.notes) {
      if (n.end > t0 && n.start < t1 && n.pitch >= pLow && n.pitch <= pHigh) this.selection.add(n);
    }
  }

  deleteNotes(list) {
    if (!list.length || !this.activeTrack) return;
    this.app.pushUndo();
    const s = new Set(list);
    const trk = this.activeTrack;
    trk.notes = trk.notes.filter(n => !s.has(n));
    for (const n of list) this.selection.delete(n);
    this.app.markDirty();
  }

  // ---------- carril de velocidad ----------
  velDown(x, y) {
    const trk = this.activeTrack;
    if (!trk) return;
    let best = null, bd = 10;
    for (const n of trk.notes) {
      const dd = Math.abs(this.tickToX(n.start) - x);
      if (dd < bd) { bd = dd; best = n; }
    }
    if (!best) return;
    this.app.pushUndo();
    let items = null;
    if (this.selection.has(best) && this.selection.size > 1) {
      items = [...this.selection].map(n => ({ note: n, origVel: n.vel }));
    } else {
      this.selection.clear();
      this.selection.add(best);
    }
    this.drag = { mode: 'vel', note: best, origVel: best.vel, items };
    this.velApply(y);
    this.draw();
  }

  velApply(y) {
    const d = this.drag;
    if (!d) return;
    const frac = clamp((this.h - 6 - y) / (VEL_H - 16), 0, 1);
    const v = Math.round(1 + frac * 126);
    d.note.vel = v;
    this.lastVel = v;
    if (d.items) for (const it of d.items) it.note.vel = clamp(it.origVel + (v - d.origVel), 1, 127);
  }

  // ---------- edición por teclado ----------
  selectAll() { if (this.activeTrack) this.selection = new Set(this.activeTrack.notes); this.draw(); }
  clearSelection() { this.selection.clear(); this.draw(); }
  deleteSelection() { this.deleteNotes([...this.selection]); }

  nudge(dTicks, dPitch) {
    if (!this.selection.size) return;
    this.app.pushUndo();
    for (const n of this.selection) {
      n.start = Math.max(0, n.start + dTicks);
      n.pitch = clamp(n.pitch + dPitch, 0, 127);
    }
    this.app.markDirty();
    this.draw();
  }

  copySel() {
    if (!this.selection.size) return;
    const notes = [...this.selection];
    const minS = Math.min(...notes.map(n => n.start));
    this.clipboard = notes.map(n => ({ pitch: n.pitch, start: n.start - minS, end: n.end - minS, vel: n.vel }));
    this.app.toast(`${notes.length} nota(s) copiadas`);
  }

  cutSel() { this.copySel(); this.deleteSelection(); }

  paste() {
    const trk = this.activeTrack;
    if (!this.clipboard || !trk || !this.clipboard.length) return;
    this.app.pushUndo();
    const base = Math.max(0, this.snapTick(this.playheadTick));
    this.selection.clear();
    for (const cp of this.clipboard) {
      const n = { pitch: cp.pitch, start: base + cp.start, end: base + cp.end, vel: cp.vel };
      trk.notes.push(n);
      this.selection.add(n);
    }
    this.app.markDirty();
    this.draw();
  }

  duplicate() {
    const trk = this.activeTrack;
    if (!trk || !this.selection.size) return;
    this.app.pushUndo();
    const notes = [...this.selection];
    const minS = Math.min(...notes.map(n => n.start));
    const maxE = Math.max(...notes.map(n => n.end));
    const span = Math.max(maxE - minS, this.snapTicks() || this.tpq);
    for (const n of notes) {
      trk.notes.push({ pitch: n.pitch, start: n.start + span, end: n.end + span, vel: n.vel });
    }
    this.app.markDirty();
    this.draw();
  }

  // ---------- vista ----------
  fitContent() {
    const s = this.song;
    if (!s) return;
    let minT = Infinity, maxT = 0, minP = 127, maxP = 0, any = false;
    for (const t of s.tracks) {
      if (!t.visible) continue;
      for (const n of t.notes) {
        any = true;
        minT = Math.min(minT, n.start); maxT = Math.max(maxT, n.end);
        minP = Math.min(minP, n.pitch); maxP = Math.max(maxP, n.pitch);
      }
    }
    if (!any) { minT = 0; maxT = 8 * s.ticksPerQuarter; minP = 48; maxP = 72; }
    const spanT = Math.max(maxT - minT + s.ticksPerQuarter, s.ticksPerQuarter);
    const spanP = Math.max(maxP - minP + 4, 14);
    this.pxPerBeat = clamp((this.gridW / spanT) * this.tpq, MIN_PPB, MAX_PPB);
    this.rowH = clamp(this.gridH / spanP, MIN_ROW, MAX_ROW);
    this.scrollX = Math.max(0, minT * this.pxPerTick - 16);
    this.scrollY = Math.max(0, (127 - maxP) * this.rowH - 16);
    this.clampScroll();
    this.draw();
  }

  maybeFollow() {
    if (!this.app.synth.playing) return;
    const x = this.tickToX(this.playheadTick);
    if (x > this.w - 40 || x < KEYS_W) {
      this.scrollX = this.playheadTick * this.pxPerTick - this.gridW * 0.22;
      this.clampScroll();
    }
  }

  // ---------- dibujo ----------
  draw() {
    const g = this.g, w = this.w, h = this.h;
    if (!w || !h) return;
    const gridTop = RULER_H, gridBot = RULER_H + this.gridH, laneTop = gridBot;
    const tpq = this.tpq, ppTick = this.pxPerTick, barTicks = tpq * 4;
    const t0 = Math.floor(this.xToTick(KEYS_W)), t1 = Math.ceil(this.xToTick(w));
    const pTop = this.yToPitch(gridTop), pBot = this.yToPitch(gridBot);
    const trk = this.activeTrack;
    const act = this.app.activeTrackIndex;

    g.clearRect(0, 0, w, h);
    g.fillStyle = '#111419';
    g.fillRect(0, 0, w, h);

    // filas: sombreado de teclas negras y C
    for (let p = pBot; p <= pTop; p++) {
      const y = this.pitchToY(p);
      if (y > gridBot || y + this.rowH < gridTop) continue;
      if (isBlackKey(p)) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(KEYS_W, y, this.gridW, this.rowH); }
      if (p % 12 === 0) { g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(KEYS_W, y, this.gridW, this.rowH); }
    }

    // sombreado alterno por compás
    const b0 = Math.floor(t0 / barTicks), b1 = Math.ceil(t1 / barTicks);
    g.fillStyle = 'rgba(255,255,255,0.017)';
    for (let b = b0; b <= b1; b++) {
      if (((b % 2) + 2) % 2 === 1) {
        const x = this.tickToX(b * barTicks);
        const x2 = this.tickToX((b + 1) * barTicks);
        g.fillRect(x, gridTop, x2 - x, this.gridH);
      }
    }

    // líneas verticales: subdivisión, pulso, compás
    const snapT = this.snapTicks();
    if (snapT > 0 && snapT * ppTick >= 9) {
      g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1; g.beginPath();
      for (let t = Math.floor(t0 / snapT) * snapT; t <= t1; t += snapT) {
        const x = Math.round(this.tickToX(t)) + 0.5;
        if (x >= KEYS_W) { g.moveTo(x, gridTop); g.lineTo(x, gridBot); }
      }
      g.stroke();
    }
    if (tpq * ppTick >= 7) {
      g.strokeStyle = 'rgba(255,255,255,0.08)'; g.beginPath();
      for (let t = Math.floor(t0 / tpq) * tpq; t <= t1; t += tpq) {
        const x = Math.round(this.tickToX(t)) + 0.5;
        if (x >= KEYS_W) { g.moveTo(x, gridTop); g.lineTo(x, gridBot); }
      }
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,0.17)'; g.beginPath();
    for (let b = b0; b <= b1; b++) {
      const x = Math.round(this.tickToX(b * barTicks)) + 0.5;
      if (x >= KEYS_W) { g.moveTo(x, gridTop); g.lineTo(x, gridBot); }
    }
    g.stroke();

    // notas fantasma de otras pistas visibles
    const song = this.song;
    song.tracks.forEach((tk, i) => {
      if (i === act || !tk.visible) return;
      g.fillStyle = hexA(this.app.trackColor(i), 0.15);
      for (const n of tk.notes) {
        if (n.end < t0 || n.start > t1) continue;
        const y = this.pitchToY(n.pitch);
        if (y < gridTop - this.rowH || y > gridBot) continue;
        rr(g, this.tickToX(n.start), y + 1, Math.max(2, (n.end - n.start) * ppTick), this.rowH - 2, 3);
        g.fill();
      }
    });

    // notas de la pista activa
    const col = this.app.trackColor(act);
    if (trk) {
      const mutedDim = trk.muted ? 0.45 : 1;
      for (const n of trk.notes) {
        if (n.end < t0 || n.start > t1) continue;
        const y = this.pitchToY(n.pitch);
        if (y < gridTop - this.rowH || y > gridBot) continue;
        const x = this.tickToX(n.start);
        const nw = Math.max(2.5, (n.end - n.start) * ppTick);
        const sel = this.selection.has(n);
        g.globalAlpha = (0.32 + 0.62 * (n.vel / 127)) * mutedDim;
        g.fillStyle = col;
        rr(g, x, y + 1, nw, this.rowH - 2, 3); g.fill();
        g.globalAlpha = mutedDim;
        g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1;
        rr(g, x + 0.5, y + 1.5, nw - 1, this.rowH - 3, 3); g.stroke();
        g.globalAlpha = 1;
        if (sel) {
          g.save();
          g.shadowColor = 'rgba(255,255,255,0.75)'; g.shadowBlur = 7;
          g.strokeStyle = '#ffffff'; g.lineWidth = 1.5;
          rr(g, x - 0.5, y + 0.5, nw + 1, this.rowH - 1, 3); g.stroke();
          g.restore();
        }
        if (this.rowH >= 15 && nw >= 42) {
          g.fillStyle = 'rgba(255,255,255,0.88)';
          g.font = `600 9.5px ${FONT}`;
          g.fillText(noteName(n.pitch), x + 5, y + this.rowH / 2 + 3.5);
        }
      }
    }

    // marquee de selección
    if (this.marquee) {
      const m = this.marquee;
      const x1 = Math.min(m.x1, m.x2), x2 = Math.max(m.x1, m.x2);
      const y1 = Math.min(m.y1, m.y2), y2 = Math.max(m.y1, m.y2);
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(x1, y1, x2 - x1, y2 - y1);
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.setLineDash([4, 3]);
      g.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1, y2 - y1);
      g.setLineDash([]);
    }

    // línea de cabezal de reproducción
    const phx = this.tickToX(this.playheadTick);
    if (phx >= KEYS_W - 2 && phx <= w + 2) {
      g.save();
      g.shadowColor = 'rgba(255,255,255,0.55)'; g.shadowBlur = 5;
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(phx, gridTop); g.lineTo(phx, gridBot); g.stroke();
      g.restore();
    }

    // carril de velocidad
    this.drawVelLane(g, trk, act, t0, t1, laneTop);

    // teclado lateral
    this.drawKeys(g, gridTop, gridBot);

    // regla superior
    this.drawRuler(g, b0, b1, barTicks, tpq, phx);

    // bordes
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.moveTo(KEYS_W + 0.5, 0); g.lineTo(KEYS_W + 0.5, h);
    g.moveTo(0, RULER_H + 0.5); g.lineTo(w, RULER_H + 0.5);
    g.moveTo(0, laneTop + 0.5); g.lineTo(w, laneTop + 0.5);
    g.stroke();
  }

  drawVelLane(g, trk, act, t0, t1, laneTop) {
    const w = this.w, h = this.h;
    g.fillStyle = '#0d1015';
    g.fillRect(KEYS_W, laneTop, this.gridW, VEL_H);
    // guía al 50% y 100%
    for (const v of [50, 100]) {
      const y = (h - 6) - (VEL_H - 16) * (v / 127);
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.fillRect(KEYS_W, Math.round(y) + 0.5, this.gridW, 1);
    }
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.font = `600 9px ${FONT}`;
    g.fillText('VELOCIDAD', KEYS_W + 10, laneTop + 14);
    if (!trk) return;
    const col = this.app.trackColor(act);
    for (const n of trk.notes) {
      if (n.end < t0 || n.start > t1) continue;
      const x = this.tickToX(n.start);
      if (x < KEYS_W - 10 || x > w) continue;
      const bh = (VEL_H - 18) * (n.vel / 127);
      const bw = clamp((n.end - n.start) * this.pxPerTick - 2, 4, 16);
      const sel = this.selection.has(n);
      g.globalAlpha = 0.9;
      g.fillStyle = sel ? '#ffffff' : col;
      rr(g, x - bw / 2, (h - 6) - bh, bw, bh, 2); g.fill();
      g.globalAlpha = 1;
      if (sel) { g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1; rr(g, x - bw / 2, (h - 6) - bh, bw, bh, 2); g.stroke(); }
    }
  }

  drawKeys(g, gridTop, gridBot) {
    const playing = this.app.getPlayingPitches();
    for (let p = this.yToPitch(gridTop); p >= this.yToPitch(gridBot) - 1 && p >= 0; p--) {
      const y = this.pitchToY(p);
      if (y > gridBot || y + this.rowH < gridTop) continue;
      const black = isBlackKey(p);
      const pressCol = playing.get(p);
      if (black) {
        g.fillStyle = '#14171d';
        g.fillRect(0, y, KEYS_W, this.rowH);
        g.fillStyle = pressCol || '#0a0c10';
        rr(g, 0, y + 1, KEYS_W * 0.62, this.rowH - 2, 2); g.fill();
        if (pressCol) { g.strokeStyle = hexA(pressCol, 0.9); g.lineWidth = 1; rr(g, 0.5, y + 1.5, KEYS_W * 0.62 - 1, this.rowH - 3, 2); g.stroke(); }
      } else {
        g.fillStyle = pressCol || '#e9ebf1';
        g.fillRect(0, y, KEYS_W, this.rowH);
        g.fillStyle = 'rgba(0,0,0,0.22)';
        g.fillRect(0, y + this.rowH - 1, KEYS_W, 1);
        if (p % 12 === 0) {
          g.fillStyle = pressCol ? 'rgba(255,255,255,0.95)' : '#5f6673';
          g.font = `600 9.5px ${FONT}`;
          g.fillText('C' + (Math.floor(p / 12) - 1), KEYS_W - 24, y + this.rowH / 2 + 3.5);
        }
      }
    }
  }

  drawRuler(g, b0, b1, barTicks, tpq, phx) {
    const w = this.w;
    g.fillStyle = '#0e1116';
    g.fillRect(0, 0, w, RULER_H);
    const barW = barTicks * this.pxPerTick;
    const step = barW >= 54 ? 1 : barW >= 26 ? 2 : barW >= 13 ? 4 : 8;
    g.font = `500 10px ${FONT}`;
    for (let b = b0; b <= b1; b++) {
      if (b < 0 || b % step !== 0) continue;
      const x = this.tickToX(b * barTicks);
      if (x < KEYS_W - 6 || x > w) continue;
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillText(String(b + 1), x + 5, 13);
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fillRect(Math.round(x) + 0.5, RULER_H - 7, 1, 6);
    }
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath(); g.moveTo(0, RULER_H - 0.5); g.lineTo(w, RULER_H - 0.5); g.stroke();
    if (phx >= KEYS_W - 6 && phx <= w + 6) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(phx - 5, RULER_H - 9);
      g.lineTo(phx + 5, RULER_H - 9);
      g.lineTo(phx, RULER_H - 1);
      g.closePath(); g.fill();
    }
  }
}
