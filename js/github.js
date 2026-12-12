// ============================================================
// github.js — Cliente mínimo de la API de GitHub para abrir y
// guardar archivos .mid directamente sobre el repositorio.
// ============================================================

const API = 'https://api.github.com';

function baseHeaders(token) {
  const h = { Accept: 'application/vnd.github+json' };
  if (token) h.Authorization = 'Bearer ' + token;
  return h;
}

async function req(path, token, opts = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method: opts.method || 'GET',
      headers: { ...baseHeaders(token), ...(opts.headers || {}) },
      body: opts.body,
    });
  } catch (e) {
    throw new Error('Sin conexión con api.github.com');
  }
  if (!res.ok) {
    let msg = res.status + ' ' + res.statusText;
    try {
      const j = await res.json();
      if (j.message) msg = j.message;
    } catch (e) { /* sin cuerpo JSON */ }
    if (res.status === 401) msg = 'Token inválido o sin permisos (401)';
    if (res.status === 403) msg = 'Acceso denegado: revisa los permisos del token (403)';
    if (res.status === 404) msg = 'No encontrado: revisa owner/repo/rama (404)';
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return res;
}

function encPath(p) {
  return String(p).replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
}

// Lista todos los .mid / .midi del repositorio (árbol recursivo)
export async function listMidiFiles(owner, repo, branch, token) {
  const r = await req(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`, token);
  const j = await r.json();
  if (j.truncated) throw new Error('El repositorio es demasiado grande para listar completo');
  return (j.tree || [])
    .filter(e => e.type === 'blob' && /\.(mid|midi)$/i.test(e.path))
    .map(e => ({ path: e.path, size: e.size, sha: e.sha }));
}

// Descarga el contenido binario del archivo
export async function getFileRaw(owner, repo, path, branch, token) {
  const r = await req(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encPath(path)}?ref=${encodeURIComponent(branch)}`,
    token, { headers: { Accept: 'application/vnd.github.raw' } });
  return await r.arrayBuffer();
}

// SHA actual del archivo (null si no existe)
export async function getFileSha(owner, repo, path, branch, token) {
  try {
    const r = await req(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encPath(path)}?ref=${encodeURIComponent(branch)}`, token);
    const j = await r.json();
    return j.sha || null;
  } catch (e) {
    if (e.status === 404) return null; // archivo nuevo
    throw e;
  }
}

// Guarda (crea o actualiza) el archivo en el repositorio = commit
export async function putFile(owner, repo, path, branch, bytes, message, token) {
  const sha = await getFileSha(owner, repo, path, branch, token);
  const body = { message, content: toB64(bytes), branch };
  if (sha) body.sha = sha;
  const r = await req(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encPath(path)}`,
    token, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return await r.json();
}

export function toB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return btoa(s);
}

// Intenta deducir owner/repo a partir de la URL actual (GitHub Pages o parámetros)
export function guessRepo() {
  try {
    const u = new URL(location.href);
    const q = k => u.searchParams.get(k);
    if (q('repo')) {
      const [owner, repo] = q('repo').split('/');
      if (owner && repo) return { owner, repo, branch: q('branch') || 'main' };
    }
    if (location.hostname.endsWith('.github.io')) {
      const owner = location.hostname.split('.')[0];
      const parts = location.pathname.split('/').filter(Boolean);
      const repo = parts[0] || owner;
      return { owner, repo, branch: 'main' };
    }
  } catch (e) { /* ignorar */ }
  return null;
}
