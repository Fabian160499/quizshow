'use strict';
// Schutz vor Tippfehlern im Browser-Code: alle Skripte müssen sich fehlerfrei einlesen lassen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
test('Browser-Code (assets/js und Skripte in den HTML-Seiten) ohne Syntaxfehler', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'syntax-'));
  const check = (code, label) => {
    const f = path.join(tmp, 'c.mjs'); fs.writeFileSync(f, code);
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { assert.fail(`${label}: ${String(e.stderr).split('\n').slice(0, 5).join('\n')}`); }
  };
  for (const f of fs.readdirSync(path.join(ROOT, 'assets', 'js')).filter((x) => x.endsWith('.js'))) check(fs.readFileSync(path.join(ROOT, 'assets', 'js', f), 'utf8'), f);
  for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].forEach((m, i) => check(m[1], `${f} Skript ${i + 1}`));
  }
});
