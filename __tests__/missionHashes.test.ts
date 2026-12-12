/**
 * Mission content hashes in url.json (scripts/lib/mission-hashes.js, spec 028).
 *
 * The test vectors are shared with city-alert (bundledMissionHashes.test.ts and
 * contentHash.test.ts): if one side changes the hash, both sides must change.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';

const require = createRequire(import.meta.url);
const {
  contentHash,
  computeMissionHashes,
  computeMissionListHash,
  updateUrlConfig,
  isUpToDate,
} = require('../scripts/lib/mission-hashes.js');

describe('contentHash', () => {
  it('is the first 16 hex characters of SHA-256 (shared test vectors)', () => {
    expect(contentHash('[{"id":"1"}]\n')).toBe('22c5cdc133217232');
    expect(contentHash('[{"id":"ė"}]\n')).toBe('9136e002130805ad');
  });

  it('ignores a BOM and Windows line endings', () => {
    expect(contentHash('﻿[{"id":"1"}]\r\n')).toBe('22c5cdc133217232');
  });
});

describe('computeMissionHashes', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-hashes-'));
    fs.writeFileSync(path.join(dir, 'ona.json'), '[{"id":"1"}]\n');
    fs.writeFileSync(path.join(dir, 'ona_extended.json'), '[{"id":"ė"}]\n');
    fs.writeFileSync(path.join(dir, 'kaunas.json'), '[{"id":"1"}]\r\n');
    fs.writeFileSync(path.join(dir, 'lost_extended.json'), '[]\n');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('hashes main and extended separately, sorted by code, skips extended without main', () => {
    expect(computeMissionHashes(dir)).toEqual({
      kaunas: { tasks: '22c5cdc133217232' },
      ona: { tasks: '22c5cdc133217232', extended: '9136e002130805ad' },
    });
    expect(Object.keys(computeMissionHashes(dir))).toEqual(['kaunas', 'ona']);
  });
});

describe('updateUrlConfig', () => {
  const base = {
    baseUrl: 'https://example.invalid',
    remoteMissions: ['ona', 'kaunas'],
    remoteMissionVersions: { ona: '1.0.16', kaunas: '1.0.15' },
  };

  it('first run: adds the hashes and changes no version tag', () => {
    const hashes = { ona: { tasks: 'a' }, kaunas: { tasks: 'b' } };
    const { config, changed, bumped } = updateUrlConfig(base, hashes);

    expect(config.remoteMissionHashes).toEqual(hashes);
    expect(config.remoteMissionVersions).toEqual(base.remoteMissionVersions);
    expect(config.remoteMissions).toEqual(base.remoteMissions);
    expect(config.baseUrl).toBe(base.baseUrl);
    expect(changed).toEqual([]);
    expect(bumped).toEqual([]);
    // first run: nothing counts as new
    expect(config.remoteMissions).toEqual(base.remoteMissions);
  });

  it('a changed mission gets version 2.0.0 for old builds, an unchanged one keeps its tag', () => {
    const before = { ...base, remoteMissionHashes: { ona: { tasks: 'a', extended: 'x' }, kaunas: { tasks: 'b' } } };
    const { config, changed, bumped } = updateUrlConfig(before, {
      ona: { tasks: 'a', extended: 'y' },
      kaunas: { tasks: 'b' },
    });

    expect(changed).toEqual(['ona']);
    expect(bumped).toEqual(['ona']);
    expect(config.remoteMissionVersions).toEqual({ ona: '2.0.0', kaunas: '1.0.15' });
    expect(config.remoteMissions).toEqual(base.remoteMissions);
  });

  it('a changed mission without a version tag gets none', () => {
    const before = { ...base, remoteMissionHashes: { worlde: { tasks: 'a' } } };
    const { config, changed, bumped } = updateUrlConfig(before, { worlde: { tasks: 'b' } });

    expect(changed).toEqual(['worlde']);
    expect(bumped).toEqual([]);
    expect(config.remoteMissionVersions).not.toHaveProperty('worlde');
  });

  it('a new mission is added to remoteMissions for old builds', () => {
    const before = { ...base, remoteMissionHashes: { ona: { tasks: 'a' }, kaunas: { tasks: 'b' } } };
    const { config, added, addedToRemote } = updateUrlConfig(before, {
      ona: { tasks: 'a' },
      kaunas: { tasks: 'b' },
      kedainiu_burtininkas: { tasks: 'c' },
    });

    expect(added).toEqual(['kedainiu_burtininkas']);
    expect(addedToRemote).toEqual(['kedainiu_burtininkas']);
    expect(config.remoteMissions).toEqual(['ona', 'kaunas', 'kedainiu_burtininkas']);
    expect(config.remoteMissionVersions).toEqual(base.remoteMissionVersions);
  });

  it('a new mission already in remoteMissions is not added twice', () => {
    const before = { ...base, remoteMissionHashes: { kaunas: { tasks: 'b' } } };
    const { config, addedToRemote } = updateUrlConfig(before, { kaunas: { tasks: 'b' }, ona: { tasks: 'a' } });
    expect(addedToRemote).toEqual([]);
    expect(config.remoteMissions).toEqual(['ona', 'kaunas']);
  });

  it('url.json without remoteMissionVersions stays without it', () => {
    const { config } = updateUrlConfig({ remoteMissionHashes: { ona: { tasks: 'a' } } }, { ona: { tasks: 'b' } });
    expect(config).not.toHaveProperty('remoteMissionVersions');
  });
});

describe('mission list hash', () => {
  it('is written next to the mission hashes', () => {
    const { config } = updateUrlConfig({ remoteMissionHashes: { ona: { tasks: 'a' } } }, { ona: { tasks: 'a' } }, 'list1');
    expect(config.missionListHash).toBe('list1');
  });

  it('a changed list makes url.json stale', () => {
    const hashes = { ona: { tasks: 'a' } };
    expect(isUpToDate({ remoteMissionHashes: hashes, missionListHash: 'list1' }, hashes, 'list1')).toBe(true);
    expect(isUpToDate({ remoteMissionHashes: hashes, missionListHash: 'list1' }, hashes, 'list2')).toBe(false);
    expect(isUpToDate({ remoteMissionHashes: hashes }, hashes, 'list1')).toBe(false);
  });
});

describe('isUpToDate', () => {
  it('is true only for exactly the same hashes', () => {
    const hashes = { ona: { tasks: 'a', extended: 'x' } };
    expect(isUpToDate({ remoteMissionHashes: hashes }, hashes)).toBe(true);
    expect(isUpToDate({}, hashes)).toBe(false);
    expect(isUpToDate({ remoteMissionHashes: { ona: { tasks: 'a' } } }, hashes)).toBe(false);
    expect(isUpToDate({ remoteMissionHashes: { ...hashes, gone: { tasks: 'z' } } }, hashes)).toBe(false);
  });
});

describe('url.json in this repo', () => {
  it('holds the current hashes of v1/tasks (run node scripts/mission-hashes.js)', () => {
    const root = path.join(__dirname, '..');
    const config = JSON.parse(fs.readFileSync(path.join(root, 'url.json'), 'utf8'));
    expect(
      isUpToDate(
        config,
        computeMissionHashes(path.join(root, 'v1', 'tasks')),
        computeMissionListHash(path.join(root, 'v1', 'missions.json'))
      )
    ).toBe(true);
  });
});
