#!/usr/bin/env node

/**
 * Writes the hash of every v1/tasks file into url.json `remoteMissionHashes`
 * and the hash of v1/missions.json into `missionListHash`
 * (city-mission-hub spec 028; hash rules in scripts/lib/mission-hashes.js).
 * Run it after changing anything in v1/tasks or v1/missions.json; the pre-commit hook checks it.
 *
 * Usage:
 *   node scripts/mission-hashes.js          # updates url.json
 *   node scripts/mission-hashes.js --check  # exits 1 when url.json is stale, changes nothing
 *
 * url.json is rewritten as JSON with 4 spaces. For old app builds: a changed
 * mission's remoteMissionVersions tag becomes "2.0.0" and a new mission is added
 * to remoteMissions, so they download it.
 */

const fs = require('fs');
const path = require('path');
const { computeMissionHashes, computeMissionListHash, updateUrlConfig, isUpToDate } = require('./lib/mission-hashes');

const ROOT = path.join(__dirname, '..');
const URL_JSON = path.join(ROOT, 'url.json');
const TASKS_DIR = path.join(ROOT, 'v1', 'tasks');

const config = JSON.parse(fs.readFileSync(URL_JSON, 'utf8'));
const hashes = computeMissionHashes(TASKS_DIR);
const missionListHash = computeMissionListHash(path.join(ROOT, 'v1', 'missions.json'));

if (process.argv.includes('--check')) {
  if (isUpToDate(config, hashes, missionListHash)) {
    console.log(`✅ url.json mission hashes are up to date (${Object.keys(hashes).length} missions)`);
    process.exit(0);
  }
  console.error('❌ url.json mission hashes are stale. Run: node scripts/mission-hashes.js');
  process.exit(1);
}

const { config: next, changed, bumped, addedToRemote } = updateUrlConfig(config, hashes, missionListHash);
fs.writeFileSync(URL_JSON, `${JSON.stringify(next, null, 4)}\n`);

console.log(`✅ url.json: ${Object.keys(hashes).length} mission hashes`);
if (changed.length) console.log(`   changed: ${changed.join(', ')}`);
if (addedToRemote.length) console.log(`   new, added to remoteMissions for old builds: ${addedToRemote.join(', ')}`);
if (bumped.length) console.log(`   old builds will download (remoteMissionVersions → 2.0.0): ${bumped.join(', ')}`);
