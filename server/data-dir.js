'use strict';

// Wo die Show-Daten liegen (Shows, Spiele, hochgeladene Medien).
// Seit 18.11.2026 AUSSERHALB des Programmordners: im Benutzerordner unter „Quizshow-Daten“.
// So kann ein Update (neuen Quizshow-Ordner entpacken, alten ersetzen) nie mehr Daten löschen.
// Beim ersten Start wird ein vorhandener alter Ordner „data“ im Programmordner dorthin kopiert
// (das Original bleibt liegen). Bei jedem Start entsteht eine Sicherung der Datenbank.

const fs = require('fs');
const os = require('os');
const path = require('path');

const KEEP_BACKUPS = 14;

function resolveDataDir({ root, env = process.env, home = os.homedir(), log = console.log } = {}) {
  if (env.QUIZ_DATA_FILE) return { file: env.QUIZ_DATA_FILE, dir: path.dirname(env.QUIZ_DATA_FILE), moved: false };
  const dir = env.QUIZ_DATA_DIR || path.join(home, 'Quizshow-Daten');
  const file = path.join(dir, 'db.json');
  const old = path.join(root, 'data');
  let moved = false;
  if (!fs.existsSync(file) && fs.existsSync(path.join(old, 'db.json')) && !fs.existsSync(path.join(old, 'paket.json'))) {
    fs.mkdirSync(dir, { recursive: true });
    fs.cpSync(old, dir, { recursive: true, force: false, errorOnExist: false });
    moved = true;
    log(`  Daten aus „${old}“ nach „${dir}“ kopiert (der alte Ordner bleibt als Reserve liegen).`);
  }
  // Komplettpaket (data/paket.json, im Editor erstellt): einmalig übernehmen – auch wenn hier
  // schon Daten liegen. Die alten Daten werden vorher unter backups/ gesichert.
  let imported = false;
  try {
    const paket = JSON.parse(fs.readFileSync(path.join(old, 'paket.json'), 'utf8'));
    const mark = path.join(dir, 'paket-uebernommen.json');
    let done = null;
    try { done = JSON.parse(fs.readFileSync(mark, 'utf8')).stamp; } catch { /* noch keins übernommen */ }
    if (paket && paket.stamp && paket.stamp !== done && fs.existsSync(path.join(old, 'db.json'))) {
      fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
      if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dir, 'backups', `db-vor-paket-${String(paket.stamp).replace(/[^0-9]/g, '').slice(0, 12)}.json`));
      fs.copyFileSync(path.join(old, 'db.json'), file);
      if (fs.existsSync(path.join(old, 'media'))) fs.cpSync(path.join(old, 'media'), path.join(dir, 'media'), { recursive: true, force: true });
      fs.writeFileSync(mark, JSON.stringify({ stamp: paket.stamp, at: new Date().toISOString() }));
      imported = true;
      log(`  Komplettpaket vom ${String(paket.stamp).slice(0, 10)} nach „${dir}“ übernommen (vorherige Daten in backups/ gesichert).`);
    }
  } catch { /* kein Paket */ }
  fs.mkdirSync(dir, { recursive: true });
  return { file, dir, moved, imported };
}

// Sicherung beim Start: backups/db-JJJJ-MM-TT_HH-MM.json, die letzten KEEP_BACKUPS bleiben.
function backupDb(file, now = new Date()) {
  if (!fs.existsSync(file)) return null;
  const dir = path.join(path.dirname(file), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const p2 = (n) => String(n).padStart(2, '0');
  const name = `db-${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}_${p2(now.getHours())}-${p2(now.getMinutes())}.json`;
  const target = path.join(dir, name);
  fs.copyFileSync(file, target);
  const all = fs.readdirSync(dir).filter((f) => /^db-.*\.json$/.test(f)).sort();
  for (const f of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) fs.rmSync(path.join(dir, f), { force: true });
  return target;
}

module.exports = { resolveDataDir, backupDb, KEEP_BACKUPS };
