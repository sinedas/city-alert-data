#!/usr/bin/env node

/**
 * Writes the hash of every v1/tasks file into v1/url.json `remoteMissionHashes`
 * and the hash of v1/missions.json into `missionListHash`
 * (city-mission-hub spec 028; hash rules in scripts/lib/mission-hashes.js),
 * then copies v1/url.json to the root url.json (spec 029).
 * Run it after changing anything in v1/tasks, v1/missions.json or v1/url.json;
 * the pre-commit hook checks it.
 *
 * v1/url.json is the one to edit: Cloudflare Pages serves it next to the content
 * and new builds read it first. The root url.json is a copy for old builds and
 * the app's GitHub fallback; a hand edit there is refused by --check.
 *
 * Usage:
 *   node scripts/mission-hashes.js          # updates v1/url.json and the root copy
 *   node scripts/mission-hashes.js --check  # exits 1 when stale or the copies differ, changes nothing
 *
 * url.json is rewritten as JSON with 4 spaces. For old app builds: a changed
 * mission's remoteMissionVersions tag becomes "2.0.0" and a new mission is added
 * to remoteMissions, so they download it.
 */

const fs = require('fs');
const path = require('path');
const { computeMissionHashes, computeMissionListHash, updateUrlConfig, isUpToDate } = require('./lib/mission-hashes');

const ROOT = path.join(__dirname, '..');
const URL_JSON = path.join(ROOT, 'v1', 'url.json');
const ROOT_COPY = path.join(ROOT, 'url.json');
const TASKS_DIR = path.join(ROOT, 'v1', 'tasks');

const urlText = fs.readFileSync(URL_JSON, 'utf8');
const config = JSON.parse(urlText);
const hashes = computeMissionHashes(TASKS_DIR);
const missionListHash = computeMissionListHash(path.join(ROOT, 'v1', 'missions.json'));

if (process.argv.includes('--check')) {
  const rootText = fs.existsSync(ROOT_COPY) ? fs.readFileSync(ROOT_COPY, 'utf8') : null;
  let ok = true;
  if (!isUpToDate(config, hashes, missionListHash)) {
    console.error('❌ v1/url.json mission hashes are stale. Run: node scripts/mission-hashes.js');
    ok = false;
  }
  if (rootText !== urlText) {
    console.error('❌ url.json differs from v1/url.json. Edit v1/url.json only, then run: node scripts/mission-hashes.js');
    ok = false;
  }
  if (!ok) process.exit(1);
  console.log(`✅ v1/url.json mission hashes are up to date (${Object.keys(hashes).length} missions), url.json is the same`);
  process.exit(0);
}

const { config: next, changed, bumped, addedToRemote } = updateUrlConfig(config, hashes, missionListHash);
const nextText = `${JSON.stringify(next, null, 4)}\n`;
fs.writeFileSync(URL_JSON, nextText);
fs.writeFileSync(ROOT_COPY, nextText);

console.log(`✅ v1/url.json: ${Object.keys(hashes).length} mission hashes (copied to url.json)`);
if (changed.length) console.log(`   changed: ${changed.join(', ')}`);
if (addedToRemote.length) console.log(`   new, added to remoteMissions for old builds: ${addedToRemote.join(', ')}`);
if (bumped.length) console.log(`   old builds will download (remoteMissionVersions → 2.0.0): ${bumped.join(', ')}`);
