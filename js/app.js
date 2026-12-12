// ============================================================
// app.js — Orquestación: estado, pistas, transporte, guardado
// (local con File System Access / GitHub / descarga), atajos.
// ============================================================

import {
  parseMidi, writeMidi, songEndTick, snapshot, restore, emptySong, newTrackFull, noteName,
} from './midi.js';
import { Synth } from './synth.js';
import { PianoRoll } from './pianoroll.js';
import * as gh from './github.js';
import * as fsx from './fs.js';

const PALETTE = ['#7c5cff', '#22d3ee', '#34d399', '#fbbf24', '#fb7185', '#60a5fa', '#f472b6', '#a3e635', '#f97316', '#2dd4bf'];

const GM = [
  'Piano acústico', 'Piano acústico brillante', 'Piano eléctrico', 'Piano honky-tonk', 'Piano eléctrico 1',
  'Piano eléctrico 2', 'Clavecordio', 'Clavicordio', 'Celesta', 'Glockenspiel', 'Caja de música', 'Vibráfono',
  'Marimba', 'Xilófono', 'Campanas tubulares', 'Dulcémele', 'Órgano de barras', 'Órgano percusivo', 'Órgano rock',
  'Órgano de iglesia', 'Órgano de lengüetas', 'Acordeón', 'Armónica', 'Acordeón tango', 'Guitarra acústica (nylon)',
  'Guitarra acústica (acero)', 'Guitarra eléctrica (jazz)', 'Guitarra eléctrica (limpia)', 'Guitarra eléctrica (sordina)',
  'Guitarra saturada', 'Guitarra distorsión', 'Armónicos de guitarra', 'Bajo acústico', 'Bajo eléctrico (dedos)',
  'Bajo eléctrico (púa)', 'Bajo sin trastes', 'Slap bass 1', 'Slap bass 2', 'Bajo sintetizado 1', 'Bajo sintetizado 2',
  'Violín', 'Viola', 'Violonchelo', 'Contrabajo', 'Cuerdas trémolo', 'Cuerdas pizzicato', 'Arpa orquestal', 'Timbales',
  'Ensamble de cuerdas 1', 'Ensamble de cuerdas 2', 'Cuerdas sintetizadas 1', 'Cuerdas sintetizadas 2', 'Coro (aah)',
  'Voces (ooh)', 'Coro sintetizado', 'Golpe orquestal', 'Trompeta', 'Trombón', 'Tuba', 'Trompeta con sordina',
  'Trompa francesa', 'Sección de metales', 'Metales sintetizados 1', 'Metales sintetizados 2', 'Saxo soprano',
  'Saxo alto', 'Saxo tenor', 'Saxo barítono', 'Oboe', 'Corno inglés', 'Fagot', 'Clarinete', 'Flautín', 'Flauta',
  'Flauta dulce', 'Flauta de pan', 'Botella soplada', 'Shakuhachi', 'Silbato', 'Ocarina', 'Solista 1 (cuadrada)',
  'Solista 2 (diente de sierra)', 'Solista 3 (calliope)', 'Solista 4 (chiff)', 'Solista 5 (charang)', 'Solista 6 (voz)',
  'Solista 7 (quintas)', 'Solista 8 (bajo + solista)', 'Colchón 1 (new age)', 'Colchón 2 (cálido)', 'Colchón 3 (polisintetizador)',
  'Colchón 4 (coro)', 'Colchón 5 (inclinado)', 'Colchón 6 (metálico)', 'Colchón 7 (halo)', 'Colchón 8 (barrido)',
  'FX 1 (lluvia)', 'FX 2 (banda sonora)', 'FX 3 (cristal)', 'FX 4 (atmósfera)', 'FX 5 (brillo)', 'FX 6 (duendes)',
  'FX 7 (ecos)', 'FX 8 (ciencia ficción)', 'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Gaita', 'Violín folk',
  'Shanai', 'Campanilla', 'Agogó', 'Batería de acero', 'Bloque de madera', 'Taiko', 'Tom melódico', 'Tambor sintetizado',
  'Plato invertido', 'Ruido de traste', 'Ruido de aliento', 'Orilla del mar', 'Canto de pájaro', 'Teléfono', 'Helicóptero',
  'Aplausos', 'Disparo',
];

const SNAP_OPTIONS = [
  ['1/1', 4], ['1/2', 2], ['1/4', 1], ['1/8', 0.5], ['1/16', 0.25], ['1/32', 0.125],
  ['1/8T', 1 / 3], ['1/16T', 1 / 6], ['Libre', 0],
];

const $ = id => document.getElementById(id);

const app = {
  song: null,
  fileName: null,
  source: null,        // 'local' | 'github' | 'demo' | 'new'
  fileHandle: null,
  dirty: false,
  activeTrackIndex: 0,
  ghCtx: null,         // {owner, repo, branch, path}
  synth: new Synth(),
  roll: null,
  undoStack: [],
  redoStack: [],

  // ---------------- arranque ----------------
  init() {
    this.el = {
      btnNew: $('btnNew'), btnOpen: $('btnOpen'), btnOpenGh: $('btnOpenGh'),
      btnSave: $('btnSave'), btnSaveGh: $('btnSaveGh'), btnDl: $('btnDl'),
      btnUndo: $('btnUndo'), btnRedo: $('btnRedo'),
      btnHelp: $('btnHelp'), btnAddTrack: $('btnAddTrack'),
      trackList: $('trackList'), fileInfo: $('fileInfo'),
      empty: $('emptyState'), drop: $('dropOverlay'),
      toasts: $('toasts'),
      btnPlay: $('btnPlay'), btnStop: $('btnStop'), btnLoop: $('btnLoop'),
      pos: $('posDisplay'), bpm: $('bpmInput'), speed: $('speedSel'), vol: $('volSlider'),
      // herramientas
      toolDraw: $('toolDraw'), toolSelect: $('toolSelect'), toolErase: $('toolErase'),
      snap: $('snapSel'), zoomOut: $('zoomOut'), zoomIn: $('zoomIn'), zoomFit: $('zoomFit'),
      // modales
      mGh: $('modalGh'), mGhSave: $('modalGhSave'), mHelp: $('modalHelp'), mConfirm: $('modalConfirm'),
      ghToken: $('ghToken'), ghOwner: $('ghOwner'), ghRepo: $('ghRepo'), ghBranch: $('ghBranch'),
      ghList: $('ghList'), ghConnect: $('ghConnect'), ghOpen: $('ghOpenFile'),
      gsOwner: $('gsOwner'), gsRepo: $('gsRepo'), gsBranch: $('gsBranch'), gsPath: $('gsPath'),
      gsMsg: $('gsMsg'), gsSave: $('gsSave'),
      confirmText: $('confirmText'), confirmOk: $('confirmOk'), confirmCancel: $('confirmCancel'),
      emptyOpen: $('emptyOpen'), emptyGh: $('emptyGh'), emptyDemo: $('emptyDemo'), emptyNew: $('emptyNew'),
      fileInput: $('fileInput'),
      iconPlay: $('iconPlay'), iconPause: $('iconPause'),
    };

    this.roll = new PianoRoll($('roll'), this);
    this.synth.onStop = () => this.updatePlayBtn();

    // botones de archivo
    this.el.btnNew.onclick = () => this.guardDirty(() => this.newSong());
    this.el.btnOpen.onclick = () => this.openLocal();
    this.el.btnOpenGh.onclick = () => this.showGhOpen();
    this.el.btnSave.onclick = () => this.save();
    this.el.btnSaveGh.onclick = () => this.showGhSave();
    this.el.btnDl.onclick = () => this.download();
    this.el.btnUndo.onclick = () => this.undo();
    this.el.btnRedo.onclick = () => this.redo();
    this.el.btnHelp.onclick = () => this.openModal(this.el.mHelp);
    this.el.btnAddTrack.onclick = () => this.addTrack();

    // herramientas
    const setTool = t => {
      this.roll.tool = t;
      for (const [b, v] of [[this.el.toolDraw, 'draw'], [this.el.toolSelect, 'select'], [this.el.toolErase, 'erase']]) {
        b.classList.toggle('active', v === t);
      }
    };
    this.el.toolDraw.onclick = () => setTool('draw');
    this.el.toolSelect.onclick = () => setTool('select');
    this.el.toolErase.onclick = () => setTool('erase');
    setTool('draw');

    for (const [label, val] of SNAP_OPTIONS) {
      const o = document.createElement('option');
      o.value = String(val); o.textContent = 'Rejilla ' + label;
      this.el.snap.appendChild(o);
    }
    this.el.snap.value = '0.25';
    this.el.snap.onchange = () => { this.roll.snapBeats = parseFloat(this.el.snap.value); this.roll.draw(); };
    this.el.zoomOut.onclick = () => { this.roll.zoomH(1 / 1.3, KEYS_CENTER(this.roll)); this.roll.draw(); };
    this.el.zoomIn.onclick = () => { this.roll.zoomH(1.3, KEYS_CENTER(this.roll)); this.roll.draw(); };
    this.el.zoomFit.onclick = () => this.roll.fitContent();

    // transporte
    this.el.btnPlay.onclick = () => this.togglePlay();
    this.el.btnStop.onclick = () => { this.synth.stop(); this.roll.playheadTick = 0; this.updatePlayBtn(); this.updatePos(); this.roll.draw(); };
    this.el.btnLoop.onclick = () => {
      this.synth.loop = !this.synth.loop;
      this.el.btnLoop.classList.toggle('active', this.synth.loop);
    };
    this.el.bpm.onchange = () => this.setBpm(parseFloat(this.el.bpm.value));
    this.el.speed.onchange = () => { this.synth.speed = parseFloat(this.el.speed.value); };
    this.el.vol.oninput = () => { this.synth.setVolume(parseFloat(this.el.vol.value) / 100); };
    this.el.vol.value = '80';

    // pistas
    this.el.trackList.addEventListener('click', e => this.onTrackClick(e));
    this.el.trackList.addEventListener('change', e => this.onTrackChange(e));
    this.el.trackList.addEventListener('input', e => this.onTrackInput(e));

    // estado vacío
    this.el.emptyOpen.onclick = () => this.openLocal();
    this.el.emptyGh.onclick = () => this.showGhOpen();
    this.el.emptyDemo.onclick = () => this.guardDirty(() => this.loadSong(this.demoSong(), 'demo.mid', 'demo'));
    this.el.emptyNew.onclick = () => this.guardDirty(() => this.newSong());

    // archivo oculto para navegadores sin FS Access
    this.el.fileInput.onchange = async () => {
      const f = this.el.fileInput.files[0];
      if (f) await this.loadLocalFile({ file: f });
      this.el.fileInput.value = '';
    };

    // GitHub: abrir
    this.el.ghConnect.onclick = () => this.ghConnectList();
    this.el.ghOpen.onclick = () => this.ghOpenSelected();
    // GitHub: guardar
    this.el.gsSave.onclick = () => this.ghSaveNow();
    this.el.confirmOk.onclick = () => {
      this.closeModal(this.el.mConfirm);
      if (this._confirmFn) { const f = this._confirmFn; this._confirmFn = null; f(); }
    };
    this.el.confirmCancel.onclick = () => this.closeModal(this.el.mConfirm);

    // botones de cierre [data-close] de los modales
    document.querySelectorAll('[data-close]').forEach(b => {
      b.onclick = () => this.closeModal(b.closest('.modal'));
    });

    // cerrar modales con clic en fondo o Esc
    for (const m of [this.el.mGh, this.el.mGhSave, this.el.mHelp, this.el.mConfirm]) {
      m.addEventListener('pointerdown', e => { if (e.target === m) this.closeModal(m); });
    }

    // arrastrar y soltar
    let dragDepth = 0;
    window.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; this.el.drop.classList.add('show'); });
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; this.el.drop.classList.remove('show'); } });
    window.addEventListener('drop', async e => {
      e.preventDefault();
      dragDepth = 0;
      this.el.drop.classList.remove('show');
      const res = await fsx.fromDataTransfer(e.dataTransfer);
      if (!res) { this.toast('Arrastra un archivo .mid o .midi', 'error'); return; }
      this.guardDirty(async () => {
        if (res.handle) {
          const { buf, name } = await fsx.readHandle(res.handle);
          this.loadSong(buf, name, 'local', res.handle);
        } else {
          await this.loadLocalFile(res);
        }
      });
    });

    // atajos de teclado
    document.addEventListener('keydown', e => this.onKey(e));

    // aviso al salir con cambios
    window.addEventListener('beforeunload', e => {
      if (this.dirty) { e.preventDefault(); e.returnValue = ''; }
    });

    // bucle de animación
    const loop = () => {
      if (this.song) {
        if (this.synth.playing) {
          const end = songEndTick(this.song);
          const t = Math.min(this.synth.position(), end);
          this.roll.playheadTick = t;
          this.roll.maybeFollow();
        }
        this.updatePos();
        this.roll.draw();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    this.updateFileInfo();
    this.toast('Bienvenido: abre un .mid, conéctate a GitHub o prueba la demo', 'info', 5);
  },

  // ---------------- utilidades UI ----------------
  toast(msg, type = 'info', secs = 3.5) {
    const d = document.createElement('div');
    d.className = 'toast ' + type;
    d.textContent = msg;
    this.el.toasts.appendChild(d);
    requestAnimationFrame(() => d.classList.add('in'));
    setTimeout(() => {
      d.classList.remove('in');
      setTimeout(() => d.remove(), 350);
    }, secs * 1000);
  },

  openModal(m) { m.classList.add('open'); },
  closeModal(m) { m.classList.remove('open'); },

  modalConfirm(text, fn) {
    this.el.confirmText.textContent = text;
    this._confirmFn = fn;
    this.openModal(this.el.mConfirm);
  },

  guardDirty(fn) {
    if (this.dirty) this.modalConfirm('Hay cambios sin guardar que se perderán. ¿Continuar?', fn);
    else fn();
  },

  // ---------------- carga de canciones ----------------
  newSong() {
    const s = emptySong();
    this.loadSong(s, 'nueva-cancion.mid', 'new');
    this.toast('Canción nueva: dibuja notas con la herramienta lápiz');
  },

  openLocal() {
    if (fsx.canFS) {
      fsx.pickOpenHandle()
        .then(async h => {
          this.guardDirty(async () => {
            const { buf, name } = await fsx.readHandle(h);
            this.loadSong(buf, name, 'local', h);
          });
        })
        .catch(err => { if (err && err.name !== 'AbortError') this.toast('No se pudo abrir: ' + err.message, 'error'); });
    } else {
      this.el.fileInput.click();
    }
  },

  async loadLocalFile(res) {
    const { buf, name } = await fsx.readInputFile(res.file);
    this.loadSong(buf, name, 'local', null);
  },

  loadSong(bufOrSong, name, source, handle = null) {
    try {
      const song = (bufOrSong instanceof ArrayBuffer) ? parseMidi(bufOrSong) : bufOrSong;
      this.song = song;
      this.fileName = name || 'cancion.mid';
      this.source = source;
      this.fileHandle = handle;
      this.activeTrackIndex = Math.min(this.activeTrackIndex, song.tracks.length - 1);
      this.undoStack = []; this.redoStack = [];
      this.dirty = false;
      this.roll.selection.clear();
      this.roll.playheadTick = 0;
      this.synth.stop();
      this.synth.loop = this.synth.loop;
      this.roll.fitContent();
      this.renderTracks();
      this.refreshSynth();
      this.updateFileInfo();
      this.el.empty.classList.add('hidden');
      const bpm0 = song.tempos.find(t => t.tick === 0);
      this.el.bpm.value = bpm0 ? Math.round(bpm0.bpm) : Math.round(song.tempos[0]?.bpm || 120);
      this.updatePlayBtn();
    } catch (err) {
      this.toast('Error al leer el MIDI: ' + err.message, 'error', 6);
    }
  },

  // ---------------- guardado ----------------
  bytes() { return writeMidi(this.song); },

  async save() {
    if (!this.song) { this.toast('No hay ninguna canción abierta', 'error'); return; }
    if (this.source === 'github' && this.ghCtx) return this.ghSaveNow(true);
    if (this.fileHandle) {
      try {
        await fsx.writeHandle(this.fileHandle, this.bytes());
        this.dirty = false;
        this.updateFileInfo();
        this.toast('Guardado sobre el mismo archivo (sin descargar)', 'ok');
      } catch (err) {
        this.toast('No se pudo guardar: ' + err.message, 'error', 6);
      }
      return;
    }
    if (fsx.canFS) return this.saveAs();
    this.download();
  },

  async saveAs() {
    if (!this.song) return;
    try {
      const h = await fsx.pickSaveHandle(this.fileName || 'cancion.mid');
      await fsx.writeNewHandle(h, this.bytes());
      this.fileHandle = h;
      this.source = 'local';
      this.dirty = false;
      this.updateFileInfo();
      this.toast('Guardado: a partir de ahora Ctrl+S sobrescribe este archivo', 'ok');
    } catch (err) {
      if (err && err.name !== 'AbortError') this.toast('No se pudo guardar: ' + err.message, 'error', 6);
    }
  },

  download() {
    if (!this.song) return;
    fsx.downloadBytes(this.bytes(), this.fileName || 'cancion.mid');
    this.toast('Archivo .mid descargado');
  },

  // ---------------- GitHub ----------------
  ghPrefs() {
    try { return JSON.parse(localStorage.getItem('midi2.gh') || 'null') || {}; }
    catch (e) { return {}; }
  },
  ghSavePrefs(p) { localStorage.setItem('midi2.gh', JSON.stringify(p)); },
  ghToken() { return localStorage.getItem('midi2.ghToken') || ''; },

  showGhOpen() {
    const guess = gh.guessRepo() || {};
    const prefs = this.ghPrefs();
    this.el.ghOwner.value = prefs.owner || guess.owner || 'luisfader';
    this.el.ghRepo.value = prefs.repo || guess.repo || 'midi2';
    this.el.ghBranch.value = prefs.branch || guess.branch || 'main';
    this.el.ghToken.value = this.ghToken();
    this.el.ghList.innerHTML = '<div class="gh-hint">Introduce tus datos y pulsa «Conectar» para ver los .mid del repositorio.</div>';
    this.openModal(this.el.mGh);
  },

  async ghConnectList() {
    const owner = this.el.ghOwner.value.trim();
    const repo = this.el.ghRepo.value.trim();
    const branch = this.el.ghBranch.value.trim() || 'main';
    const token = this.el.ghToken.value.trim();
    if (!owner || !repo) { this.toast('Indica owner y repositorio', 'error'); return; }
    this.el.ghList.innerHTML = '<div class="gh-hint">Conectando…</div>';
    try {
      const files = await gh.listMidiFiles(owner, repo, branch, token);
      this.ghSavePrefs({ owner, repo, branch });
      localStorage.setItem('midi2.ghToken', token);
      this._ghFiles = files;
      this._ghSel = null;
      if (!files.length) {
        this.el.ghList.innerHTML = '<div class="gh-hint">No hay archivos .mid en «' + owner + '/' + repo + '» (rama ' + branch + '). Puedes guardar uno nuevo desde «Guardar en GitHub».</div>';
        return;
      }
      this.el.ghList.innerHTML = '';
      files.forEach((f, i) => {
        const row = document.createElement('button');
        row.className = 'gh-file';
        row.innerHTML = '<span class="gh-path">' + f.path + '</span><span class="gh-size">' + (f.size / 1024).toFixed(1) + ' KB</span>';
        row.onclick = () => {
          this._ghSel = i;
          [...this.el.ghList.children].forEach(c => c.classList.remove('sel'));
          row.classList.add('sel');
        };
        row.ondblclick = () => { this._ghSel = i; this.ghOpenSelected(); };
        this.el.ghList.appendChild(row);
      });
    } catch (err) {
      this.el.ghList.innerHTML = '<div class="gh-hint err">' + err.message + '</div>';
    }
  },

  async ghOpenSelected() {
    if (this._ghSel === null || this._ghSel === undefined) { this.toast('Elige primero un archivo de la lista', 'error'); return; }
    const f = this._ghFiles[this._ghSel];
    const owner = this.el.ghOwner.value.trim(), repo = this.el.ghRepo.value.trim();
    const branch = this.el.ghBranch.value.trim() || 'main';
    const token = this.el.ghToken.value.trim();
    try {
      this.el.ghOpen.textContent = 'Abriendo…';
      const buf = await gh.getFileRaw(owner, repo, f.path, branch, token);
      this.closeModal(this.el.mGh);
      this.guardDirty(() => {
        this.loadSong(buf, f.path.split('/').pop(), 'github');
        this.ghCtx = { owner, repo, branch, path: f.path };
        this.updateFileInfo();
      });
    } catch (err) {
      this.toast('No se pudo abrir: ' + err.message, 'error', 6);
    } finally {
      this.el.ghOpen.textContent = 'Abrir';
    }
  },

  showGhSave() {
    if (!this.song) { this.toast('No hay ninguna canción abierta', 'error'); return; }
    const prefs = this.ghPrefs();
    const guess = gh.guessRepo() || {};
    const ctx = this.ghCtx || {};
    this.el.gsOwner.value = ctx.owner || prefs.owner || guess.owner || 'luisfader';
    this.el.gsRepo.value = ctx.repo || prefs.repo || guess.repo || 'midi2';
    this.el.gsBranch.value = ctx.branch || prefs.branch || guess.branch || 'main';
    this.el.gsPath.value = ctx.path || this.fileName || 'cancion.mid';
    this.el.gsMsg.value = 'Actualizar ' + (ctx.path || this.fileName || 'cancion.mid') + ' desde MIDI Studio';
    this.openModal(this.el.mGhSave);
  },

  async ghSaveNow(fromShortcut = false) {
    if (!this.song) return;
    const owner = this.el.gsOwner.value.trim(), repo = this.el.gsRepo.value.trim();
    const branch = this.el.gsBranch.value.trim() || 'main';
    let path = this.el.gsPath.value.trim();
    const token = this.ghToken();
    if (!fromShortcut) token = this.el.ghToken ? token : token; // el token se guarda al conectar
    if (!owner || !repo || !path) { this.toast('Completa owner, repo y ruta del archivo', 'error'); return; }
    if (!token) {
      this.toast('Primero conecta tu token en «Abrir GitHub» (se guarda solo en este navegador)', 'error', 6);
      this.showGhOpen();
      return;
    }
    if (!/\.(mid|midi)$/i.test(path)) path += '.mid';
    this.el.gsSave.textContent = 'Guardando…';
    try {
      const res = await gh.putFile(owner, repo, path, branch, this.bytes(), this.el.gsMsg.value.trim() || 'Actualizar archivo MIDI', token);
      this.ghCtx = { owner, repo, branch, path };
      this.source = 'github';
      this.dirty = false;
      this.ghSavePrefs({ owner, repo, branch });
      this.updateFileInfo();
      this.closeModal(this.el.mGhSave);
      const url = res && res.commit && res.commit.html_url;
      this.toast('Guardado en GitHub como commit' + (url ? ': ' + url : ''), 'ok', 6);
    } catch (err) {
      this.toast('No se pudo guardar en GitHub: ' + err.message, 'error', 7);
    } finally {
      this.el.gsSave.textContent = 'Guardar en GitHub';
    }
  },

  // ---------------- pistas ----------------
  trackColor(i) {
    const t = this.song && this.song.tracks[i];
    return (t && t.color) || PALETTE[i % PALETTE.length];
  },

  renderTracks() {
    const list = this.el.trackList;
    list.innerHTML = '';
    if (!this.song) return;
    this.song.tracks.forEach((t, i) => {
      const row = document.createElement('div');
      row.className = 'track' + (i === this.activeTrackIndex ? ' active' : '');
      row.dataset.idx = i;
      row.innerHTML = `
        <button class="dot" data-act="color" style="background:${this.trackColor(i)}" title="Cambiar color"></button>
        <div class="tmain">
          <input class="tname" data-act="name" value="${(t.name || 'Pista ' + (i + 1)).replace(/"/g, '&quot;')}">
          <select class="tprog" data-act="program" title="Instrumento (program change)">${GM.map((n, pi) =>
            `<option value="${pi}" ${pi === (t.program ?? 0) ? 'selected' : ''}>${pi + 1}. ${n}</option>`).join('')}</select>
        </div>
        <div class="tbtns">
          <button class="tbtn m ${t.muted ? 'on' : ''}" data-act="mute" title="Silenciar">M</button>
          <button class="tbtn s ${t.solo ? 'on' : ''}" data-act="solo" title="Solo">S</button>
          <button class="tbtn eye ${t.visible ? '' : 'off'}" data-act="visible" title="Mostrar/ocultar en el piano roll">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
          <button class="tbtn del" data-act="delete" title="Eliminar pista">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>`;
      list.appendChild(row);
    });
  },

  onTrackClick(e) {
    const btn = e.target.closest('[data-act]');
    const row = e.target.closest('.track');
    if (!row) return;
    const i = +row.dataset.idx;
    if (!btn) {
      this.activeTrackIndex = i;
      this.roll.selection.clear();
      this.renderTracks();
      return;
    }
    const t = this.song.tracks[i];
    const act = btn.dataset.act;
    if (act === 'mute') { t.muted = !t.muted; btn.classList.toggle('on', t.muted); this.refreshSynth(); }
    else if (act === 'solo') { t.solo = !t.solo; btn.classList.toggle('on', t.solo); this.refreshSynth(); }
    else if (act === 'visible') { t.visible = !t.visible; btn.classList.toggle('off', !t.visible); }
    else if (act === 'color') {
      const cur = PALETTE.indexOf(this.trackColor(i));
      t.color = PALETTE[(cur + 1 + PALETTE.length) % PALETTE.length];
      btn.style.background = t.color;
    } else if (act === 'delete') {
      if (this.song.tracks.length <= 1) { this.toast('La canción necesita al menos una pista', 'error'); return; }
      this.pushUndo();
      this.song.tracks.splice(i, 1);
      this.activeTrackIndex = Math.max(0, Math.min(this.activeTrackIndex, this.song.tracks.length - 1));
      this.renderTracks();
      this.refreshSynth();
      this.markDirty();
    }
  },

  onTrackChange(e) {
    const row = e.target.closest('.track');
    if (!row) return;
    const i = +row.dataset.idx;
    const t = this.song.tracks[i];
    if (e.target.dataset.act === 'program') {
      t.program = +e.target.value;
      this.markDirty();
    }
  },

  onTrackInput(e) {
    const row = e.target.closest('.track');
    if (!row) return;
    const i = +row.dataset.idx;
    if (e.target.dataset.act === 'name') {
      this.song.tracks[i].name = e.target.value;
      this.markDirty();
    }
  },

  addTrack() {
    if (!this.song) { this.toast('Crea o abre una canción primero', 'error'); return; }
    this.pushUndo();
    const n = this.song.tracks.length + 1;
    const ch = (this.song.tracks.length + 1) % 16;
    this.song.tracks.push(newTrackFull('Pista ' + n, 0, ch === 9 ? 10 : ch));
    this.activeTrackIndex = this.song.tracks.length - 1;
    this.renderTracks();
    this.refreshSynth();
    this.markDirty();
  },

  // ---------------- deshacer / rehacer ----------------
  sig() {
    const s = this.song;
    if (!s) return '';
    let out = s.ticksPerQuarter + '|' + s.tempos.map(t => t.tick + ':' + Math.round(t.bpm * 100)).join(',') + '|';
    for (const t of s.tracks) {
      out += t.name + '#' + t.program + '#' + t.channel + '#';
      for (const n of t.notes) out += n.pitch + ',' + n.start + ',' + n.end + ',' + n.vel + ';';
      out += '|ev:' + (t.events ? t.events.length : 0) + '|';
    }
    return out;
  },

  pushUndo() {
    if (!this.song) return;
    const sig = this.sig();
    if (this.undoStack.length && this.undoStack[this.undoStack.length - 1].sig === sig) return;
    this.undoStack.push({ snap: snapshot(this.song), sig });
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
  },

  undo() {
    if (!this.undoStack.length || !this.song) { this.toast('Nada que deshacer'); return; }
    const cur = { snap: snapshot(this.song), sig: this.sig() };
    const prev = this.undoStack.pop();
    this.redoStack.push(cur);
    restore(this.song, prev.snap);
    this.afterHistory();
  },

  redo() {
    if (!this.redoStack.length || !this.song) { this.toast('Nada que rehacer'); return; }
    const cur = { snap: snapshot(this.song), sig: this.sig() };
    const nxt = this.redoStack.pop();
    this.undoStack.push(cur);
    restore(this.song, nxt.snap);
    this.afterHistory();
  },

  afterHistory() {
    this.activeTrackIndex = Math.max(0, Math.min(this.activeTrackIndex, this.song.tracks.length - 1));
    this.roll.selection.clear();
    this.renderTracks();
    this.refreshSynth();
    const bpm0 = this.song.tempos.find(t => t.tick === 0);
    this.el.bpm.value = bpm0 ? Math.round(bpm0.bpm) : Math.round(this.song.tempos[0]?.bpm || 120);
    this.markDirty();
  },

  markDirty() {
    if (!this.dirty) {
      this.dirty = true;
      this.updateFileInfo();
    }
  },

  // ---------------- reproducción ----------------
  refreshSynth() {
    if (!this.song) { this.synth.setSong([], this.song ? this.song.tempos : [], 480, 0); return; }
    const anySolo = this.song.tracks.some(t => t.solo);
    const notes = [];
    this.song.tracks.forEach((t, i) => {
      if (t.muted || !t.visible) return;
      if (anySolo && !t.solo) return;
      for (const n of t.notes) notes.push({ start: n.start, end: n.end, pitch: n.pitch, vel: n.vel, trackIndex: i });
    });
    notes.sort((a, b) => a.start - b.start);
    this.synth.setSong(notes, this.song.tempos, this.song.ticksPerQuarter, songEndTick(this.song));
  },

  togglePlay() {
    if (!this.song) { this.toast('Abre o crea una canción primero'); return; }
    if (this.synth.playing) this.synth.pause();
    else this.synth.play(this.roll.playheadTick);
    this.updatePlayBtn();
  },

  updatePlayBtn() {
    const p = this.synth.playing;
    this.el.iconPlay.style.display = p ? 'none' : '';
    this.el.iconPause.style.display = p ? '' : 'none';
    this.el.btnPlay.classList.toggle('active', p);
  },

  seek(tick) {
    this.roll.playheadTick = tick;
    this.synth.seek(tick);
    this.updatePos();
  },

  updatePos() {
    const t = this.roll.playheadTick;
    const tpq = this.song ? this.song.ticksPerQuarter : 480;
    const barTicks = tpq * 4;
    const bar = Math.floor(t / barTicks) + 1;
    const beat = Math.floor((t % barTicks) / tpq) + 1;
    this.el.pos.textContent = bar + '.' + beat;
  },

  setBpm(v) {
    if (!this.song || !isFinite(v)) return;
    v = Math.max(20, Math.min(300, v));
    this.pushUndo();
    const t0 = this.song.tempos[0];
    if (t0 && t0.tick === 0) t0.bpm = v;
    else this.song.tempos.unshift({ tick: 0, bpm: v });
    this.el.bpm.value = v;
    this.refreshSynth();
    this.markDirty();
    this.roll.draw();
  },

  setBpmNoUndo(v) { /* reservado */ },

  // ---------------- teclado ----------------
  onKey(e) {
    const tgt = e.target;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
    if (!this.song) return;
    const mod = e.ctrlKey || e.metaKey;
    const st = this.roll.snapTicks() || Math.round(this.tpq / 4);
    if (e.code === 'Space') { e.preventDefault(); this.togglePlay(); return; }
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); return; }
    if (mod && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); this.redo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); this.save(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); this.roll.selectAll(); return; }
    if (mod && e.key.toLowerCase() === 'c') { this.roll.copySel(); return; }
    if (mod && e.key.toLowerCase() === 'x') { this.roll.cutSel(); return; }
    if (mod && e.key.toLowerCase() === 'v') { this.roll.paste(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); this.roll.duplicate(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.roll.deleteSelection(); return; }
    if (e.key === 'Escape') { this.roll.clearSelection(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); this.roll.nudge(-st, 0); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); this.roll.nudge(st, 0); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); this.roll.nudge(0, e.shiftKey ? 12 : 1); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); this.roll.nudge(0, e.shiftKey ? -12 : -1); return; }
    if (e.key === '1') { this.el.toolDraw.click(); return; }
    if (e.key === '2') { this.el.toolSelect.click(); return; }
    if (e.key === '3') { this.el.toolErase.click(); return; }
  },

  get tpq() { return this.song ? this.song.ticksPerQuarter : 480; },

  // ---------------- info de archivo ----------------
  updateFileInfo() {
    if (!this.song) { this.el.fileInfo.innerHTML = '<span class="fname">Sin archivo</span>'; return; }
    const src = { local: 'archivo local', github: 'repositorio GitHub', demo: 'demo', new: 'canción nueva' }[this.source] || '';
    const dot = this.dirty ? ' <span class="fdot" title="Cambios sin guardar"></span>' : '';
    this.el.fileInfo.innerHTML = `<span class="fname">${this.fileName || ''}</span> <span class="fsrc">· ${src}${this.ghCtx && this.source === 'github' ? ' (' + this.ghCtx.owner + '/' + this.ghCtx.repo + ')' : ''}</span>${dot}`;
    document.title = (this.dirty ? '● ' : '') + (this.fileName || 'MIDI Studio') + ' · midi2';
  },

  // ---------------- notas sonando (iluminar teclas) ----------------
  getPlayingPitches() {
    const map = new Map();
    if (!this.song) return map;
    const t = this.roll.playheadTick;
    const anySolo = this.song.tracks.some(tr => tr.solo);
    this.song.tracks.forEach((tr, i) => {
      if (tr.muted || !tr.visible) return;
      if (anySolo && !tr.solo) return;
      for (const n of tr.notes) {
        if (n.start <= t && n.end > t && !map.has(n.pitch)) map.set(n.pitch, this.trackColor(i));
      }
    });
    return map;
  },

  preview(pitch, vel = 100) { this.synth.preview(pitch, vel); },

  // ---------------- canción demo ----------------
  demoSong() {
    const song = emptySong();
    song.tempos = [{ tick: 0, bpm: 112 }];
    const tpq = song.ticksPerQuarter;
    const piano = newTrackFull('Piano', 0, 0);
    const bass = newTrackFull('Bajo', 33, 1);
    const drums = newTrackFull('Batería', 0, 9);
    const N = (trk, pitch, start, dur, vel = 100) => trk.notes.push({ pitch, start, dur: 0, end: start + dur, vel });

    // progresión Am F C G (2 compases cada una? 1 compás cada una x8)
    const chords = [
      [57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62],
      [57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62],
    ];
    const melody = [
      [69, 0, 3], [72, 3, 3], [76, 6, 2], [74, 8, 2], [72, 10, 2], [69, 12, 4],
      [69, 16, 3], [72, 19, 3], [77, 22, 2], [76, 24, 2], [72, 26, 2], [69, 28, 4],
      [67, 32, 2], [72, 34, 2], [76, 36, 4], [74, 40, 2], [72, 42, 2], [67, 44, 4],
      [74, 48, 3], [76, 51, 3], [79, 54, 2], [76, 56, 4], [72, 60, 4],
    ];
    const bar = tpq * 4;
    chords.forEach((ch, ci) => {
      const base = ci * bar;
      ch.forEach(p => N(piano, p, base, bar - tpq / 2, 62));
    });
    for (const [p, b16, len] of melody) N(piano, p, b16 * (tpq / 4), len * (tpq / 4), 104);

    const roots = [45, 41, 36, 43, 45, 41, 36, 43];
    roots.forEach((r, ci) => {
      const base = ci * bar;
      N(bass, r, base, tpq * 1.5, 96);
      N(bass, r, base + tpq * 2, tpq, 88);
      N(bass, r + 7, base + tpq * 3, tpq, 84);
    });

    for (let bi = 0; bi < 8; bi++) {
      const base = bi * bar;
      N(drums, 36, base, tpq / 4, 110);
      N(drums, 38, base + tpq, tpq / 4, 96);
      N(drums, 36, base + tpq * 2, tpq / 4, 105);
      N(drums, 36, base + tpq * 2.75, tpq / 4, 70);
      N(drums, 38, base + tpq * 3, tpq / 4, 96);
      for (let e = 0; e < 8; e++) N(drums, 42, base + e * (tpq / 2), tpq / 4, e % 2 ? 58 : 74);
    }
    song.tracks = [piano, bass, drums];
    return song;
  },
};

function KEYS_CENTER(roll) {
  return roll.scrollX + roll.gridW / 2 + KEYS_W;
}

window.app = app;
app.init();
