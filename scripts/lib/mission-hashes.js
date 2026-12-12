/**
 * Mission content hashes (city-mission-hub spec 028).
 *
 * The app downloads a mission's task file only when its hash in url.json
 * (`remoteMissionHashes`) differs from the bundled copy and from the copy it
 * stored last time. The same hash is computed in three places, which must stay
 * in step:
 *   - here (url.json, city-alert-data),
 *   - city-alert/scripts/mission-hashes.js (constants/bundledMissionHashes.ts),
 *   - city-alert/utils/contentHash.ts (checks what the app downloaded).
 *
 * Hash = SHA-256 of the file text with a leading BOM removed and CRLF turned
 * into LF (a Windows checkout must give the same hash as the served file),
 * lower-case hex, first 16 characters. Main and extended files are hashed
 * separately, so a change to one downloads only that file.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const HASH_LENGTH = 16;

/** Version tag no app build has: old builds always download that mission. */
const OLD_BUILD_FETCH_VERSION = '2.0.0';

const EXTENDED_SUFFIX = '_extended.json';

function normalizeContent(text) {
  return text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

function contentHash(text) {
  return crypto
    .createHash('sha256')
    .update(normalizeContent(text), 'utf8')
    .digest('hex')
    .slice(0, HASH_LENGTH);
}

/**
 * `{ [code]: { tasks, extended? } }` for every `<code>.json` in the folder,
 * sorted by code. An `<code>_extended.json` without its main file is ignored.
 */
function computeMissionHashes(tasksDir) {
  const files = new Set(fs.readdirSync(tasksDir).filter((name) => name.endsWith('.json')));
  const read = (name) => fs.readFileSync(path.join(tasksDir, name), 'utf8');
  const hashes = {};
  const codes = [...files]
    .filter((name) => !name.endsWith(EXTENDED_SUFFIX))
    .map((name) => name.slice(0, -'.json'.length))
    .sort();
  for (const code of codes) {
    const entry = { tasks: contentHash(read(`${code}.json`)) };
    const extendedName = `${code}${EXTENDED_SUFFIX}`;
    if (files.has(extendedName)) entry.extended = contentHash(read(extendedName));
    hashes[code] = entry;
  }
  return hashes;
}

/** Hash of v1/missions.json: the app skips downloading an unchanged list (url.json `missionListHash`). */
function computeMissionListHash(missionsFile) {
  return contentHash(fs.readFileSync(missionsFile, 'utf8'));
}

function sameEntry(a, b) {
  return !!a && !!b && a.tasks === b.tasks && a.extended === b.extended;
}

/**
 * url.json with the new hashes, plus what old app builds (before spec 028) need:
 * - a mission whose hash changed against the previous `remoteMissionHashes` gets
 *   `remoteMissionVersions[code] = "2.0.0"` when it has a tag, so old builds stop
 *   trusting their bundle for it;
 * - a new mission (no previous hash, while url.json already had hashes) is added
 *   to `remoteMissions`, so old builds download it instead of finding no tasks.
 * The first run (no hashes yet) only adds the hashes. Every other key stays.
 */
function updateUrlConfig(config, hashes, missionListHash) {
  const previous = config.remoteMissionHashes || {};
  const hadHashes = Object.keys(previous).length > 0;
  const changed = Object.keys(hashes).filter(
    (code) => previous[code] && !sameEntry(previous[code], hashes[code])
  );
  const added = hadHashes ? Object.keys(hashes).filter((code) => !previous[code]) : [];
  const next = { ...config, remoteMissionHashes: hashes };
  if (missionListHash !== undefined) next.missionListHash = missionListHash;
  const addedToRemote = [];
  if (Array.isArray(config.remoteMissions)) {
    const remoteMissions = [...config.remoteMissions];
    for (const code of added) {
      if (!remoteMissions.includes(code)) {
        remoteMissions.push(code);
        addedToRemote.push(code);
      }
    }
    next.remoteMissions = remoteMissions;
  }
  const bumped = [];
  if (config.remoteMissionVersions && typeof config.remoteMissionVersions === 'object') {
    const versions = { ...config.remoteMissionVersions };
    for (const code of changed) {
      if (code in versions && versions[code] !== OLD_BUILD_FETCH_VERSION) {
        versions[code] = OLD_BUILD_FETCH_VERSION;
        bumped.push(code);
      }
    }
    next.remoteMissionVersions = versions;
  }
  return { config: next, changed, bumped, added, addedToRemote };
}

/** True when url.json already holds exactly these hashes (and this list hash, when given). */
function isUpToDate(config, hashes, missionListHash) {
  if (missionListHash !== undefined && config.missionListHash !== missionListHash) return false;
  const stored = config.remoteMissionHashes || {};
  const codes = new Set([...Object.keys(stored), ...Object.keys(hashes)]);
  return [...codes].every((code) => sameEntry(stored[code], hashes[code]));
}

module.exports = {
  HASH_LENGTH,
  OLD_BUILD_FETCH_VERSION,
  normalizeContent,
  contentHash,
  computeMissionHashes,
  computeMissionListHash,
  updateUrlConfig,
  isUpToDate,
};
