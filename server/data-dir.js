'use strict';

// Wo die Show-Daten liegen (Shows, Spiele, hochgeladene Medien).
// Seit 29.11.2026 wieder IM Programmordner unter „data“ – so ist ein einziger Ordner alles,
// was man (z. B. über Google Drive) auf einen anderen Rechner bringen muss.
//
// Schutz bei Updates: Bei jedem Start und alle paar Minuten spiegelt der Server die Daten nach
// „Quizshow-Sicherung“ im Benutzerordner. Fehlt nach einem Update (Ordner ersetzt) der Ordner
// „data“, holt der Server die Daten beim Start automatisch von dort zurück.
//
// Umzug: Lagen die Daten vorher im Benutzerordner unter „Quizshow-Daten“ (18.–29.11.2026),
// werden sie beim ersten Start einmalig in den Programmordner geholt.

const fs = require('fs');
const os = require('os');
const path = require('path');

const KEEP_BACKUPS = 14;
const MARK = 'daten-hier.json';

function resolveDataDir({ root, env = process.env, home = os.homedir(), log = console.log } = {}) {
  if (env.QUIZ_DATA_FILE) return { file: env.QUIZ_DATA_FILE, dir: path.dirname(env.QUIZ_DATA_FILE), safety: null, moved: false, restored: false };
  if (env.QUIZ_DATA_DIR) {
    fs.mkdirSync(env.QUIZ_DATA_DIR, { recursive: true });
    return { file: path.join(env.QUIZ_DATA_DIR, 'db.json'), dir: env.QUIZ_DATA_DIR, safety: null, moved: false, restored: false };
  }
  const dir = path.join(root, 'data');
  const file = path.join(dir, 'db.json');
  const mark = path.join(dir, MARK);
  const safety = env.QUIZ_SAFETY_DIR || path.join(home, 'Quizshow-Sicherung');
  const legacy = path.join(home, 'Quizshow-Daten');
  let moved = false, restored = false;

  const legacyDone = path.join(legacy, 'umgezogen.json');
  if (!fs.existsSync(mark) && fs.existsSync(path.join(legacy, 'db.json')) && !fs.existsSync(legacyDone)) {
    // Einmaliger Umzug aus dem Benutzerordner zurück in den Programmordner.
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dir, 'backups', 'db-alte-reserve-vor-umzug.json'));
    fs.cpSync(legacy, dir, { recursive: true, force: true });
    try {
      fs.writeFileSync(path.join(legacy, 'NICHT MEHR BENUTZT – Daten liegen jetzt im Quizshow-Ordner.txt'),
        `Seit ${new Date().toLocaleString('de-DE')} liegen die Show-Daten im Programmordner unter „data“:\n${dir}\n\nDieser Ordner ist nur noch eine alte Kopie und kann gelöscht werden.\n`);
    } catch { /* egal */ }
    try { fs.writeFileSync(legacyDone, JSON.stringify({ nach: dir, at: new Date().toISOString() })); } catch { /* egal */ }
    moved = true;
    log(`  Daten aus „${legacy}“ in den Programmordner geholt: ${dir}`);
  } else if (!fs.existsSync(file) && fs.existsSync(path.join(safety, 'db.json'))) {
    // Programmordner wurde ersetzt (Update) – Daten aus der Sicherung zurückholen.
    fs.mkdirSync(dir, { recursive: true });
    fs.cpSync(safety, dir, { recursive: true, force: false, errorOnExist: false });
    restored = true;
    log(`  Ordner „data“ fehlte – Daten aus der Sicherung „${safety}“ zurückgeholt.`);
  }
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(mark)) fs.writeFileSync(mark, JSON.stringify({ since: new Date().toISOString() }));
  return { file, dir, safety, moved, restored };
}

// Daten in die Sicherung außerhalb des Programmordners spiegeln (Datenbank + neue/geänderte Medien).
function mirrorSafety(dir, safety) {
  if (!safety || !fs.existsSync(path.join(dir, 'db.json'))) return false;
  fs.mkdirSync(path.join(safety, 'media'), { recursive: true });
  const tmp = path.join(safety, 'db.json.tmp');
  fs.copyFileSync(path.join(dir, 'db.json'), tmp);
  fs.renameSync(tmp, path.join(safety, 'db.json'));
  const media = path.join(dir, 'media');
  if (fs.existsSync(media)) {
    for (const f of fs.readdirSync(media)) {
      const src = path.join(media, f), dst = path.join(safety, 'media', f);
      const s = fs.statSync(src);
      if (!s.isFile()) continue;
      let d = null; try { d = fs.statSync(dst); } catch { /* neu */ }
      if (!d || d.size !== s.size || (f === 'names.json' && d.mtimeMs < s.mtimeMs)) fs.copyFileSync(src, dst);
    }
  }
  fs.writeFileSync(path.join(safety, 'LIESMICH.txt'), `Automatische Sicherung der Quizshow-Daten (Stand ${new Date().toLocaleString('de-DE')}).\nOriginal: ${dir}\nWird nach einem Update automatisch zurückgeholt. Nicht von Hand bearbeiten.\n`);
  return true;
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
  const all = fs.readdirSync(dir).filter((f) => /^db-\d.*\.json$/.test(f)).sort();
  for (const f of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) fs.rmSync(path.join(dir, f), { force: true });
  return target;
}

module.exports = { resolveDataDir, mirrorSafety, backupDb, KEEP_BACKUPS };
