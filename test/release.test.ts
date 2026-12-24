import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { AUTHORITIES } from 'mihrab-methods/core';
import { loadAuthority } from '../src/engine/loader.js';
import { VERSION } from '../src/version.js';

const read = (file: string) => fs.readFileSync(file, 'utf8');

describe('what a release is made of', () => {
  it('has one version, in every place it is written', () => {
    assert.equal(VERSION, JSON.parse(read('package.json')).version);
    assert.equal(VERSION, /^version: "?([\d.]+)"?$/m.exec(read('homeassistant-addon/config.yaml'))?.[1]);
    assert.equal(VERSION, /^FROM ghcr\.io\/mihrabhq\/mihrab-cli:([\d.]+)$/m.exec(read('homeassistant-addon/Dockerfile'))?.[1]);
    const hexos = JSON.parse(read('hexos/mihrab.json'));
    assert.equal(VERSION, hexos.metadata.version);
    assert.equal(VERSION, hexos.app_values.image.tag.split('@')[0]);
  });

  it('says how many authorities there are, as many as there are', () => {
    for (const file of ['README.md', 'homeassistant-addon/DOCS.md']) {
      assert.match(read(file), new RegExp(`${AUTHORITIES.length} national and regional authorities`), file);
    }
  });

  it('can load every authority the library has (a standalone program carries only those named in the code)', async () => {
    const source = read('src/engine/loader.ts');
    for (const a of AUTHORITIES) {
      await loadAuthority(a);
      assert.ok(source.includes(`mihrab-methods/${a}'`), `${a} is not imported by name`);
    }
  });
});
