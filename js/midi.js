// ============================================================
// midi.js — Parser y escritor de archivos MIDI (SMF) sin dependencias
// Modelo de canción:
//   song = { ticksPerQuarter, tempos:[{tick,bpm}], timesigs:[{tick,num,den}],
//            tracks:[{ name, channel, program, notes:[{pitch,start,end,vel}],
//                      events:[raw no-note events], muted, solo, visible }] }
// ============================================================

export function parseMidi(buf) {
  const u8 = new Uint8Array(buf);
  if (u8.length < 14) throw new Error('Archivo demasiado pequeño para ser MIDI');
  if (!(u8[0] === 0x4d && u8[1] === 0x54 && u8[2] === 0x68 && u8[3] === 0x64)) {
    throw new Error('No es un archivo MIDI válido (falta la cabecera MThd)');
  }
  const d = new DataView(buf);
  const hlen = d.getUint32(4);
  const format = d.getUint16(8);
  const ntrk = d.getUint16(10);
  const division = d.getUint16(12);
  if (division & 0x8000) throw new Error('MIDI con base SMPTE no soportado todavía');
  const tpq = division || 480;

  const tempos = [];
  const timesigs = [];
  const tracks = [];

  let p = 8 + hlen;
  while (p + 8 <= u8.length && tracks.length < ntrk) {
    const id = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]);
    const clen = d.getUint32(p + 4);
    p += 8;
    if (id !== 'MTrk') { p += clen; continue; } // chunk desconocido: se salta
    const end = Math.min(p + clen, u8.length);
    tracks.push(parseTrack(u8, p, end, tempos, timesigs, tpq));
    p = end;
  }
  if (!tracks.length) tracks.push(newTrack('Pista 1'));
  tempos.sort((a, b) => a.tick - b.tick);
  timesigs.sort((a, b) => a.tick - b.tick);
  return { format, ticksPerQuarter: tpq, tempos, timesigs, tracks };
}

function newTrack(name) {
  return { name, channel: null, program: null, notes: [], events: [], muted: false, solo: false, visible: true };
}

function parseTrack(u8, start, end, tempos, timesigs, tpq) {
  const t = newTrack('');
  const open = new Map(); // "ch:pitch" -> pila de notas abiertas
  let p = start, tick = 0, running = 0, channel = null;
  const dec = new TextDecoder();

  const openNote = (ch, pit, at, vel) => {
    const k = ch + ':' + pit;
    let stack = open.get(k);
    if (!stack) { stack = []; open.set(k, stack); }
    stack.push({ at, vel });
  };
  const closeNote = (ch, pit, at) => {
    const stack = open.get(ch + ':' + pit);
    if (stack && stack.length) {
      const n = stack.pop();
      t.notes.push({ pitch: pit, start: n.at, end: Math.max(n.at + 1, at), vel: n.vel });
    }
  };

  while (p < end) {
    // delta time (variable length quantity)
    let dt = 0, b;
    do { b = u8[p++]; dt = (dt << 7) | (b & 0x7f); } while (b & 0x80 && p < end);
    tick += dt;
    if (p >= end) break;

    let status = u8[p];
    if (status & 0x80) {
      p++;
      if (status < 0xf0) running = status;
    } else {
      status = running; // running status
      if (!status) break; // archivo corrupto
    }

    if (status === 0xff) { // meta evento
      const type = u8[p++];
      let len = 0;
      do { b = u8[p++]; len = (len << 7) | (b & 0x7f); } while (b & 0x80 && p < end);
      const data = u8.slice(p, Math.min(p + len, end));
      p += len;
      if (type === 0x2f) break; // fin de pista
      if (type === 0x51 && data.length >= 3) {
        const us = (data[0] << 16) | (data[1] << 8) | data[2];
        if (us > 0) tempos.push({ tick, bpm: 60000000 / us });
      } else if (type === 0x58 && data.length >= 2) {
        timesigs.push({ tick, num: data[0], den: Math.pow(2, data[1]) });
      } else if (type === 0x03) {
        if (!t.name) t.name = dec.decode(data).replace(/\0/g, '').trim();
      } else {
        t.events.push({ tick, kind: 'meta', status: 0xff, metaType: type, data });
      }
    } else if (status === 0xf0 || status === 0xf7) { // sysex
      let len = 0;
      do { b = u8[p++]; len = (len << 7) | (b & 0x7f); } while (b & 0x80 && p < end);
      const data = u8.slice(p, Math.min(p + len, end));
      p += len;
      t.events.push({ tick, kind: 'sysex', status, data });
    } else {
      const cmd = status & 0xf0;
      const ch = status & 0x0f;
      if (channel === null) channel = ch;
      if (cmd === 0x90) {
        const pit = u8[p++] & 0x7f, vel = u8[p++] & 0x7f;
        if (vel > 0) openNote(ch, pit, tick, vel); else closeNote(ch, pit, tick);
      } else if (cmd === 0x80) {
        const pit = u8[p++] & 0x7f; p++;
        closeNote(ch, pit, tick);
      } else if (cmd === 0xb0 || cmd === 0xa0 || cmd === 0xe0) {
        const d1 = u8[p++] & 0x7f, d2 = u8[p++] & 0x7f;
        t.events.push({ tick, kind: 'ch', status, d: [d1, d2] });
      } else if (cmd === 0xc0) {
        const d1 = u8[p++] & 0x7f;
        if (t.program === null) t.program = d1;
        t.events.push({ tick, kind: 'ch', status, d: [d1] });
      } else if (cmd === 0xd0) {
        const d1 = u8[p++] & 0x7f;
        t.events.push({ tick, kind: 'ch', status, d: [d1] });
      } else {
        p++; // estado desconocido: saltar un byte para no colgarse
      }
    }
  }

  // cerrar notas que quedaron abiertas
  let maxEnd = 0;
  for (const n of t.notes) maxEnd = Math.max(maxEnd, n.end);
  for (const [k, stack] of open) {
    const ci = k.indexOf(':');
    const ch = +k.slice(0, ci), pit = +k.slice(ci + 1);
    for (const n of stack) t.notes.push({ pitch: pit, start: n.at, end: Math.max(n.at + tpq, maxEnd), vel: n.vel });
  }
  t.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  t.channel = channel;
  return t;
}

// ------------------------------------------------------------
// Escritor
// ------------------------------------------------------------

export function writeMidi(song) {
  const tpq = song.ticksPerQuarter || 480;
  const tracks = song.tracks.length ? song.tracks : [newTrack('Pista 1')];
  const format = tracks.length > 1 ? 1 : 0;

  const out = new ByteBuilder();
  out.ascii('MThd'); out.u32(6); out.u16(format); out.u16(tracks.length); out.u16(tpq);
  const tempoSrc = (song.tempos && song.tempos.length) ? song.tempos : [{ tick: 0, bpm: 120 }];
  const sigSrc = song.timesigs || [];

  tracks.forEach((t, ti) => {
    const evs = [];
    const ch = Math.max(0, Math.min(15, t.channel ?? 0));
    if (t.name) evs.push({ tick: 0, ord: 0, bytes: [0xff, 0x03, ...vlq(encLen(t.name)), ...encText(t.name)] });
    if (ti === 0) {
      for (const tm of tempoSrc) {
        const us = Math.max(1, Math.round(60000000 / Math.max(1, tm.bpm)));
        evs.push({ tick: tm.tick, ord: 0, bytes: [0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255] });
      }
      for (const sg of sigSrc) {
        const dd = Math.max(0, Math.round(Math.log2(sg.den || 4)));
        evs.push({ tick: sg.tick, ord: 0, bytes: [0xff, 0x58, 0x04, Math.max(1, sg.num || 4), dd, 24, 8] });
      }
    }
    if (t.program !== null && t.program !== undefined) {
      evs.push({ tick: 0, ord: 0, bytes: [0xc0 | ch, Math.max(0, Math.min(127, t.program))] });
    }
    for (const n of t.notes) {
      const vel = Math.max(1, Math.min(127, n.vel | 0));
      const pit = Math.max(0, Math.min(127, n.pitch | 0));
      evs.push({ tick: Math.max(0, n.start), ord: 2, bytes: [0x90 | ch, pit, vel] });
      evs.push({ tick: Math.max(n.start + 1, n.end), ord: 1, bytes: [0x80 | ch, pit, 0] });
    }
    for (const e of t.events || []) {
      if (e.kind === 'ch') {
        // evitar duplicar el program change del compás 0 (ya se emitió desde track.program)
        if ((e.status & 0xf0) === 0xc0 && e.tick === 0) continue;
        evs.push({ tick: e.tick, ord: 2, bytes: [e.status, ...(e.d || [])] });
      } else if (e.kind === 'meta') {
        evs.push({ tick: e.tick, ord: 2, bytes: [0xff, e.metaType, ...vlq(e.data.length), ...e.data] });
      } else if (e.kind === 'sysex') {
        evs.push({ tick: e.tick, ord: 2, bytes: [e.status, ...vlq(e.data.length), ...e.data] });
      }
    }
    evs.sort((a, b) => a.tick - b.tick || a.ord - b.ord);
    evs.push({ tick: lastTick(evs), ord: 9, bytes: [0xff, 0x2f, 0x00] });

    const body = new ByteBuilder();
    let prev = 0;
    for (const ev of evs) {
      body.vlq(Math.max(0, ev.tick - prev));
      prev = Math.max(prev, ev.tick);
      body.push(...ev.bytes);
    }
    out.ascii('MTrk'); out.u32(body.length); out.pushBytes(body.build());
  });
  return out.build();
}

function lastTick(evs) {
  let m = 0;
  for (const e of evs) m = Math.max(m, e.tick);
  return m;
}

function encText(s) { return Array.from(new TextEncoder().encode(s)); }
function encLen(s) { return encText(s).length; }

function vlq(v) {
  v = Math.max(0, v | 0);
  const out = [v & 0x7f];
  v >>= 7;
  while (v > 0) { out.unshift(0x80 | (v & 0x7f)); v >>= 7; }
  return out;
}

class ByteBuilder {
  constructor() { this.parts = []; this.len = 0; }
  push(...bytes) { this.parts.push(Uint8Array.from(bytes)); this.len += bytes.length; }
  pushBytes(arr) { this.parts.push(arr instanceof Uint8Array ? arr : Uint8Array.from(arr)); this.len += arr.length; }
  ascii(s) { for (const c of s) this.push(c.charCodeAt(0)); }
  u16(v) { this.push((v >> 8) & 255, v & 255); }
  u32(v) { this.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); }
  vlq(v) { this.push(...vlq(v)); }
  get length() { return this.len; }
  build() {
    const out = new Uint8Array(this.len);
    let o = 0;
    for (const part of this.parts) { out.set(part, o); o += part.length; }
    return out;
  }
}

// ------------------------------------------------------------
// Utilidades del modelo
// ------------------------------------------------------------

export function songEndTick(song) {
  let m = 0;
  for (const t of song.tracks) {
    for (const n of t.notes) m = Math.max(m, n.end);
    for (const e of t.events) m = Math.max(m, e.tick);
  }
  return m;
}

// snapshot profundo para deshacer/rehacer
export function snapshot(song) {
  return structuredClone({
    ticksPerQuarter: song.ticksPerQuarter,
    tempos: song.tempos,
    timesigs: song.timesigs,
    tracks: song.tracks,
  });
}

export function restore(song, snap) {
  song.ticksPerQuarter = snap.ticksPerQuarter;
  song.tempos = snap.tempos;
  song.timesigs = snap.timesigs;
  song.tracks = snap.tracks;
}

export function emptySong() {
  return {
    ticksPerQuarter: 480,
    tempos: [{ tick: 0, bpm: 120 }],
    timesigs: [{ tick: 0, num: 4, den: 4 }],
    tracks: [newTrack('Pista 1')],
  };
}

export function newTrackFull(name, program, channel) {
  const t = newTrack(name);
  t.program = program ?? 0;
  t.channel = channel ?? 0;
  return t;
}

// nombres de nota para etiquetas
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function noteName(pitch) { return NOTE_NAMES[pitch % 12] + (Math.floor(pitch / 12) - 1); }
export function isBlackKey(pitch) { return [1, 3, 6, 8, 10].includes(pitch % 12); }
