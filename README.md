# MIDI Studio · midi2

Editor de MIDI en el navegador, con **piano roll**, reproducción integrada y guardado directo
**sobre el mismo archivo**, sin descargas: en tu disco (File System Access API) o como commit
en un repositorio de GitHub.

![editor](https://img.shields.io/badge/dependencias-0-7c5cff) ![licencia](https://img.shields.io/badge/usos-personal-22d3ee)

## Características

- **Piano roll** en canvas: crear, mover, estirar, copiar, duplicar y borrar notas con imán de rejilla
  (desde 1/1 hasta 1/32, con tresillos o libre).
- **Carril de velocidad**: arrastra las barras inferiores para editar la velocidad (afecta a toda la selección).
- **Pistas**: color, nombre, instrumento (program change), silenciar, solo, ocultar; notas fantasma
  de las demás pistas como referencia.
- **Reproducción** con sintetizador Web Audio (sin samples), velocidad x0.5–x1.5, bucle y
  teclado iluminado según las notas que suenan.
- **Guardar sobre el mismo archivo**:
  - *Archivo local*: en Chrome/Edge/Opera, Ctrl+S sobrescribe el archivo que abriste, sin diálogos.
  - *GitHub*: abre un `.mid` de tu repo y «Guardar en GitHub» crea un commit sobre la misma ruta.
- Deshacer/rehacer (80 niveles), arrastrar y soltar, atajos de teclado completos.

## Uso en línea (GitHub Pages)

1. En este repositorio: **Settings → Pages → Build and deployment → Source: «Deploy from a branch»**.
2. Branch: **main**, carpeta: **/ (root)** → **Save**.
3. En un minuto la web estará en `https://luisfader.github.io/midi2/`.
   (Si el repositorio es privado, GitHub Pages requiere plan de pago; también puedes usarlo en local.)

Alternativa con despliegue automático: crea el archivo `.github/workflows/deploy.yml` con un
workflow de Pages estático (`actions/configure-pages` + `upload-pages-artifact` + `deploy-pages`)
y elige **Source: GitHub Actions** en Pages; la web se republicará en cada push a `main`.

## Abrir y guardar archivos de GitHub

1. Botón **GitHub** → introduce owner, repo, rama y un **token**.
2. Token: crea uno en `github.com/settings/tokens`:
   - *Fine-grained*: solo el repo que quieras, permiso **Contents: Read and write**.
   - o *Classic* con ámbito `repo`.
3. Elige el `.mid` de la lista y edítalo. **Guardar en GitHub** hará un commit con el mensaje que escribas.
   El token se guarda únicamente en tu navegador (localStorage).

## Atajos

| Tecla | Acción |
| --- | --- |
| Espacio | Reproducir / pausa |
| Ctrl+S | Guardar (mismo archivo local / commit en GitHub) |
| Ctrl+Z / Ctrl+Y | Deshacer / rehacer |
| Ctrl+A | Seleccionar todo |
| Ctrl+C / X / V | Copiar / cortar / pegar |
| Ctrl+D | Duplicar selección |
| Supr | Borrar selección |
| Flechas | Mover notas (Shift+↑↓ = octava) |
| 1 / 2 / 3 | Lápiz / selección / borrador |
| Rueda | Desplazar · Ctrl+rueda zoom tiempo · Alt+rueda zoom alturas |
| Clic derecho | Borrar nota |
| Clic en la regla | Mover cabezal de reproducción |

## Desarrollo local

Es una web 100 % estática, sin build ni dependencias:

```bash
python3 -m http.server 3000
# abre http://localhost:3000
```

Estructura:

```
index.html            Interfaz y modales
style.css             Tema oscuro (violeta/cian)
js/midi.js            Parser y escritor Standard MIDI File (formato 0 y 1)
js/synth.js           Sintetizador y planificador Web Audio
js/pianoroll.js       Editor piano roll (canvas)
js/app.js             Estado, pistas, transporte, guardado, atajos
js/fs.js              File System Access API + descarga alternativa
js/github.js          Cliente API de GitHub (árbol, lectura y commit)
```

## Limitaciones conocidas

- Standard MIDI File formato 0 y 1 (sin SMPTE ni formato 2).
- La rejilla del piano roll asume compás de 4/4.
- Los CC, el pitch bend, el tempo intermedio y otros eventos se **conservan** al guardar,
  pero todavía no se editan desde la interfaz.
- El sobrescritura local (Ctrl+S sin diálogos) requiere un navegador con File System Access API;
  en Firefox/Safari se descarga una copia.
