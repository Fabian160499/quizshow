'use strict';

// „Alles für einen anderen Rechner“: eine einzige ZIP mit Programm UND Daten.
// Aufbau:  Quizshow/…Programm…  +  Quizshow/data/{db.json, media/…, paket.json}
// Auf dem neuen Rechner: entpacken, Startdatei doppelklicken – data-dir.js übernimmt die Daten
// beim ersten Start in den Benutzerordner (vorhandene Daten werden vorher gesichert).
// Eigener kleiner ZIP-Schreiber (keine Zusatzpakete nötig).

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Programmteile, die nicht mit ins Paket gehören.
const SKIP = new Set(['node_modules', 'data', '.git', 'test', 'dist-prototype', 'dist-single', '.projekt-out', 'backups', '.DS_Store']);
// Bereits gepackte Formate werden nur gespeichert (schneller, kaum größer).
const STORE_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.ogv', '.mp3', '.m4a', '.aac', '.ogg', '.weba', '.flac', '.png', '.jpg', '.jpeg', '.webp', '.woff', '.woff2', '.zip', '.gif']);

let CRC_TABLE = null;
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// Schreibt die ZIP nach und nach in `out` (z. B. die HTTP-Antwort). entries: [{ name, file? , data?, mode? }]
async function writeZip(out, entries) {
  let closed = false;
  out.once('close', () => { closed = true; });
  const write = (buf) => {
    if (closed) return Promise.reject(new Error('Download abgebrochen.'));
    if (out.write(buf)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const done = () => { out.off('close', abort); resolve(); };
      const abort = () => { out.off('drain', done); reject(new Error('Download abgebrochen.')); };
      out.once('drain', done); out.once('close', abort);
    });
  };
  const central = [];
  let offset = 0;
  const now = dosTime(new Date());
  for (const e of entries) {
    const raw = e.data != null ? Buffer.from(e.data) : fs.readFileSync(e.file);
    const store = STORE_EXT.has(path.extname(e.name).toLowerCase()) || raw.length < 64;
    const body = store ? raw : zlib.deflateRawSync(raw, { level: 6 });
    const crc = crc32(raw);
    if (offset + body.length > 0xfffffff0) throw new Error('Das Paket wäre größer als 4 GB – bitte große Videos aus den Shows entfernen.');
    const name = Buffer.from(e.name, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); // UTF-8-Namen
    head.writeUInt16LE(store ? 0 : 8, 8); head.writeUInt16LE(now.time, 10); head.writeUInt16LE(now.date, 12);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
    await write(head); await write(name); await write(body);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE((3 << 8) | 20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(store ? 0 : 8, 10); cen.writeUInt16LE(now.time, 12); cen.writeUInt16LE(now.date, 14);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(((0o100000 | (e.mode || 0o644)) << 16) >>> 0, 38); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  for (const b of central) await write(b);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
  await write(end);
}

function programEntries(root, prefix = 'Quizshow') {
  const list = [];
  const walk = (dir, rel) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(f.name) || f.name.startsWith('.')) continue;
      const abs = path.join(dir, f.name);
      const r = rel ? `${rel}/${f.name}` : f.name;
      if (f.isDirectory()) walk(abs, r);
      else if (f.isFile()) list.push({ name: `${prefix}/${r}`, file: abs, mode: /\.(command|bat|sh)$/.test(f.name) ? 0o755 : 0o644 });
    }
  };
  walk(root, '');
  return list;
}

// Alle Einträge fürs Komplettpaket. Medien: nur Dateien, die eine Show noch verwendet.
function paketEntries({ root, data, mediaDir, prefix = 'Quizshow', now = new Date() }) {
  const json = JSON.stringify(data);
  const entries = programEntries(root, prefix);
  const stamp = now.toISOString();
  entries.push({ name: `${prefix}/data/db.json`, data: json });
  if (fs.existsSync(mediaDir)) {
    for (const f of fs.readdirSync(mediaDir)) {
      const m = /^(media_[a-f0-9]{12,40})\.[a-z0-9]+$/.exec(f);
      if ((m && json.includes(m[1])) || f === 'names.json') entries.push({ name: `${prefix}/data/media/${f}`, file: path.join(mediaDir, f) });
    }
  }
  entries.push({ name: `${prefix}/data/paket.json`, data: JSON.stringify({ stamp, note: 'Komplettpaket – wird beim ersten Start in den Ordner Quizshow-Daten übernommen.' }) });
  return entries;
}

module.exports = { writeZip, paketEntries, programEntries, crc32 };
