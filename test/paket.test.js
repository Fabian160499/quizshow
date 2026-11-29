'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { PassThrough } = require('stream');
const { writeZip, paketEntries, crc32 } = require('../server/paket');
const { resolveDataDir } = require('../server/data-dir');

// Minimaler ZIP-Leser über das zentrale Verzeichnis (prüft unseren Schreiber unabhängig).
function readZip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const mode = buf.readUInt32LE(p + 38) >>> 16, off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26), lelen = buf.readUInt16LE(off + 28);
    const body = buf.slice(off + 30 + lnlen + lelen, off + 30 + lnlen + lelen + csize);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    assert.equal(crc32(data), crc, name);
    files[name] = { data, mode };
    p += 46 + nlen + elen + clen;
  }
  return files;
}

async function zipToBuffer(entries) {
  const out = new PassThrough(); const chunks = [];
  out.on('data', (c) => chunks.push(c));
  await writeZip(out, entries); out.end();
  return Buffer.concat(chunks);
}

test('Komplettpaket: Programm + Daten + nur verwendete Medien, Startdatei ausführbar', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paket-'));
  const root = path.join(tmp, 'prog'); const media = path.join(tmp, 'media');
  fs.mkdirSync(path.join(root, 'server'), { recursive: true }); fs.mkdirSync(path.join(root, 'node_modules', 'ws'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true }); fs.mkdirSync(media);
  fs.writeFileSync(path.join(root, 'server', 'server.js'), 'x'.repeat(500));
  fs.writeFileSync(path.join(root, 'Quizshow starten (Mac).command'), '#!/bin/bash\n');
  fs.writeFileSync(path.join(root, 'node_modules', 'ws', 'a.js'), 'nein');
  fs.writeFileSync(path.join(root, 'data', 'db.json'), '{"alt":1}');
  fs.writeFileSync(path.join(media, 'media_aaaaaaaaaaaa.mp3'), Buffer.alloc(300, 7));
  fs.writeFileSync(path.join(media, 'media_bbbbbbbbbbbb.mp3'), Buffer.alloc(300, 8));
  const data = { project: { songs: ['media_aaaaaaaaaaaa'], name: 'Grüße' } };
  const files = readZip(await zipToBuffer(paketEntries({ root, data, mediaDir: media })));
  const names = Object.keys(files).sort();
  assert.ok(names.includes('Quizshow/server/server.js'));
  assert.ok(names.includes('Quizshow/data/media/media_aaaaaaaaaaaa.mp3'));
  assert.ok(!names.includes('Quizshow/data/media/media_bbbbbbbbbbbb.mp3'), 'unbenutzte Medien bleiben weg');
  assert.ok(!names.some((n) => n.includes('node_modules')));
  assert.deepEqual(JSON.parse(files['Quizshow/data/db.json'].data), data);
  assert.equal(files['Quizshow/Quizshow starten (Mac).command'].mode & 0o777, 0o755);
  assert.equal(files['Quizshow/server/server.js'].data.toString(), 'x'.repeat(500));
});

test('Komplettpaket wird beim Start einmalig übernommen, alte Daten gesichert', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paket-'));
  const root = path.join(tmp, 'prog'); const dir = path.join(tmp, 'Quizshow-Daten');
  fs.mkdirSync(path.join(root, 'data', 'media'), { recursive: true }); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'db.json'), '{"alt":true}');
  fs.writeFileSync(path.join(root, 'data', 'db.json'), '{"neu":true}');
  fs.writeFileSync(path.join(root, 'data', 'media', 'media_aaaaaaaaaaaa.mp3'), 'ton');
  fs.writeFileSync(path.join(root, 'data', 'paket.json'), JSON.stringify({ stamp: '2026-11-29T16:00:00.000Z' }));
  const env = { QUIZ_DATA_DIR: dir }; const log = () => {};
  assert.equal(resolveDataDir({ root, env, log }).imported, true);
  assert.equal(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'), '{"neu":true}');
  assert.ok(fs.existsSync(path.join(dir, 'media', 'media_aaaaaaaaaaaa.mp3')));
  const bak = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(fs.readFileSync(path.join(dir, 'backups', bak[0]), 'utf8'), '{"alt":true}');
  // Danach weiterarbeiten: beim nächsten Start wird NICHT erneut überschrieben.
  fs.writeFileSync(path.join(dir, 'db.json'), '{"bearbeitet":true}');
  assert.equal(resolveDataDir({ root, env, log }).imported, false);
  assert.equal(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'), '{"bearbeitet":true}');
});
