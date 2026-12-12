// ============================================================
// fs.js — Apertura y guardado de archivos locales.
// Con File System Access API (Chrome/Edge/Opera) se puede
// SOBREESCRIBIR el mismo archivo con Ctrl+S, sin descargas.
// En otros navegadores se usa <input type=file> + descarga.
// ============================================================

export const canFS = typeof window !== 'undefined' && 'showOpenFilePicker' in window;

const MIDI_TYPES = [{
  description: 'Archivo MIDI',
  accept: { 'audio/midi': ['.mid', '.midi'] },
}];

export async function pickOpenHandle() {
  const [h] = await window.showOpenFilePicker({ types: MIDI_TYPES, multiple: false });
  return h;
}

export async function readHandle(h) {
  const file = await h.getFile();
  return { buf: await file.arrayBuffer(), name: file.name };
}

export async function ensureReadWrite(h) {
  const opts = { mode: 'readwrite' };
  if (await h.queryPermission(opts) !== 'granted') {
    if (await h.requestPermission(opts) !== 'granted') {
      throw new Error('Permiso de escritura denegado por el navegador');
    }
  }
}

// Escribe los bytes sobre el mismo archivo del disco (sin diálogo)
export async function writeHandle(h, bytes) {
  await ensureReadWrite(h);
  const w = await h.createWritable();
  await w.write(bytes);
  await w.close();
}

export async function pickSaveHandle(suggestedName) {
  return await window.showSaveFilePicker({
    suggestedName: suggestedName || 'cancion.mid',
    types: MIDI_TYPES,
  });
}

export async function writeNewHandle(h, bytes) {
  const w = await h.createWritable();
  await w.write(bytes);
  await w.close();
}

export function downloadBytes(bytes, name) {
  const blob = new Blob([bytes], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name || 'cancion.mid';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function readInputFile(file) {
  return { buf: await file.arrayBuffer(), name: file.name };
}

// Desde un drag & drop: devuelve {handle?, file}
export async function fromDataTransfer(dt) {
  try {
    for (const item of dt.items) {
      if (item.kind === 'file' && item.getAsFileSystemHandle) {
        const h = await item.getAsFileSystemHandle();
        if (h && h.kind === 'file') {
          const f = await h.getFile();
          if (/\.(mid|midi)$/i.test(f.name)) return { handle: h, file: f };
        }
      }
    }
  } catch (e) { /* sin FS Access: usar files */ }
  const f = [...(dt.files || [])].find(f => /\.(mid|midi)$/i.test(f.name));
  return f ? { file: f } : null;
}
