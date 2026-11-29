'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveDataDir, mirrorSafety, backupDb, KEEP_BACKUPS } = require('../server/data-dir');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qs-data-'));

test('Daten im Programmordner; früherer Ordner Quizshow-Daten wird einmalig hereingeholt (alte Reserve gesichert)', () => {
  const root = tmp(), home = tmp();
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data', 'db.json'), '{"reserve":1}');
  fs.mkdirSync(path.join(home, 'Quizshow-Daten', 'media'), { recursive: true });
  fs.writeFileSync(path.join(home, 'Quizshow-Daten', 'db.json'), '{"aktuell":1}');
  fs.writeFileSync(path.join(home, 'Quizshow-Daten', 'media', 'm.mp3'), 'x');
  const r = resolveDataDir({ root, env: {}, home, log: () => {} });
  assert.equal(r.dir, path.join(root, 'data'));
  assert.equal(r.moved, true);
  assert.equal(fs.readFileSync(r.file, 'utf8'), '{"aktuell":1}');
  assert.ok(fs.existsSync(path.join(r.dir, 'media', 'm.mp3')));
  assert.equal(fs.readFileSync(path.join(r.dir, 'backups', 'db-alte-reserve-vor-umzug.json'), 'utf8'), '{"reserve":1}');
  // zweiter Start: nichts wird überschrieben
  fs.writeFileSync(r.file, '{"neu":1}');
  const r2 = resolveDataDir({ root, env: {}, home, log: () => {} });
  assert.equal(r2.moved, false);
  assert.equal(fs.readFileSync(r2.file, 'utf8'), '{"neu":1}');
  // Update (Ordner ersetzt): Sicherung zählt, NICHT der alte Ordner Quizshow-Daten
  mirrorSafety(r2.dir, r2.safety);
  fs.rmSync(path.join(root, 'data'), { recursive: true });
  const r3 = resolveDataDir({ root, env: {}, home, log: () => {} });
  assert.equal(r3.moved, false);
  assert.equal(r3.restored, true);
  assert.equal(fs.readFileSync(r3.file, 'utf8'), '{"neu":1}');
});

test('Update ersetzt den Programmordner: Daten kommen aus der Sicherung zurück', () => {
  const root = tmp(), home = tmp();
  const r = resolveDataDir({ root, env: {}, home, log: () => {} });
  fs.writeFileSync(r.file, '{"show":1}');
  fs.mkdirSync(path.join(r.dir, 'media'));
  fs.writeFileSync(path.join(r.dir, 'media', 'media_aaaaaaaaaaaa.mp3'), 'ton');
  assert.equal(mirrorSafety(r.dir, r.safety), true);
  assert.equal(r.safety, path.join(home, 'Quizshow-Sicherung'));
  fs.rmSync(root, { recursive: true }); fs.mkdirSync(root); // neue Version entpackt, ohne data
  const r2 = resolveDataDir({ root, env: {}, home, log: () => {} });
  assert.equal(r2.restored, true);
  assert.equal(fs.readFileSync(r2.file, 'utf8'), '{"show":1}');
  assert.equal(fs.readFileSync(path.join(r2.dir, 'media', 'media_aaaaaaaaaaaa.mp3'), 'utf8'), 'ton');
  // Programmordner auf einem anderen Rechner (ohne Sicherung dort): Daten aus dem Ordner selbst
  const home2 = tmp();
  const r3 = resolveDataDir({ root, env: {}, home: home2, log: () => {} });
  assert.equal(r3.restored, false);
  assert.equal(fs.readFileSync(r3.file, 'utf8'), '{"show":1}');
});

test('Sicherung beim Start, höchstens 14 bleiben', () => {
  const dir = tmp(); const file = path.join(dir, 'db.json');
  fs.writeFileSync(file, '{}');
  for (let i = 0; i < KEEP_BACKUPS + 3; i++) backupDb(file, new Date(2026, 10, 1 + i, 12, 0));
  const list = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(list.length, KEEP_BACKUPS);
  assert.ok(list.includes('db-2026-11-17_12-00.json'));
  assert.ok(!list.includes('db-2026-11-01_12-00.json'));
});
