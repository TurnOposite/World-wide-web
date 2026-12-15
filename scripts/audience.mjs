#!/usr/bin/env node
/**
 * `npm run audience` — who listens, from where and when, from a terminal: the Booth's « Listeners » side
 * (site/js/ui/audience-panel.js) in rows, read from the tower's /api/audience with the station key.
 *
 *   npm run audience                 the last 7 days
 *   npm run audience -- --days 30    or 1, 30, all
 *   npm run audience -- --csv out.csv   every session, for a spreadsheet
 *   npm run audience -- --json
 *
 * The tower and its key: TOWER_URL / TOWER_KEY, else `tower.json` (library/, or ..\Radio Tower\library on the
 * laptop — what `bot.mjs publish` uses), else deploy/fire.json's tower with TOWER_KEY.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audienceRows, hourBars } from '../site/js/ui/audience-panel.js';
import { towerSettings } from '../library/bot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function parseArgs(argv) {
  const o = { days: '7', csv: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--days') o.days = String(argv[++i] || '7');
    else if (argv[i] === '--csv') o.csv = argv[++i] || 'radio-tower-listeners.csv';
    else if (argv[i] === '--json') o.json = true;
  }
  return o;
}

function tower() {
  const t = towerSettings(path.join(ROOT, 'library'), path.join(ROOT, '..', 'Radio Tower', 'library'));
  let url = process.env.TOWER_URL || t.url;
  if (!url) { try { url = JSON.parse(fs.readFileSync(path.join(ROOT, 'deploy', 'fire.json'), 'utf8')).tower?.url; } catch { /* none */ } }
  return { url: url ? url.replace(/\/+$/, '') : null, key: process.env.TOWER_KEY || t.key };
}

/** A line of 24 blocks: the hours of the day at a glance in a terminal. */
export function sparkline(s) {
  const marks = ' ▁▂▃▄▅▆▇█';
  return hourBars(s).map((b) => marks[Math.round(b.share * 8)]).join('');
}

async function main(argv) {
  const o = parseArgs(argv);
  const { url, key } = tower();
  if (!url || !key) { console.error('No tower or no key: set TOWER_URL and TOWER_KEY, or keep them in library/tower.json.'); return 2; }
  const head = { headers: { 'x-station-key': key } };
  if (o.csv) {
    const res = await fetch(`${url}/api/audience/log?format=csv`, head);
    if (!res.ok) { console.error(`The tower answered ${res.status}.`); return 1; }
    fs.writeFileSync(o.csv, await res.text());
    console.log(`Every session written to ${o.csv}`);
    return 0;
  }
  const res = await fetch(`${url}/api/audience?days=${encodeURIComponent(o.days)}`, head);
  if (!res.ok) { console.error(res.status === 404 ? 'This tower does not count its listeners yet (update it, or AUDIENCE=0).' : `The tower answered ${res.status}.`); return 1; }
  const s = await res.json();
  if (o.json) { console.log(JSON.stringify(s, null, 1)); return 0; }
  console.log(`\n  Radio Tower listeners — ${o.days === 'all' ? 'since the start' : `the last ${o.days === '1' ? '24 hours' : `${o.days} days`}`}\n`);
  for (const [label, text] of audienceRows(s)) console.log(`  ${label.padEnd(14)} ${text}`);
  console.log(`\n  Hours (Paris)  0     6     12    18   23\n                 ${sparkline(s)}`);
  if (s.countriesFrom) console.log(`\n  Countries: ${s.countriesFrom.text} (${s.countriesFrom.url})`);
  console.log('');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (err) => { console.error(err.message); process.exit(2); });
}
