import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { seedRunningSectionOnce } from './settings.js';

const seed = (dataDir) => seedRunningSectionOnce({ dataDir });
const read = async (dataDir, name) => JSON.parse(await fs.readFile(path.join(dataDir, name), 'utf8'));
const write = (dataDir, name, value) => fs.writeFile(path.join(dataDir, name), JSON.stringify(value));
const fixture = async (t, settings = {}) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'running-section-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  await write(dataDir, 'settings.json', settings);
  return dataDir;
};

test('seeds the running section first once and preserves existing sections and Mittr settings', async (t) => {
  const sections = [{ kind: 'builtin', id: 'projects' }, { kind: 'custom', id: 'mine', name: 'My section' }];
  const dataDir = await fixture(t, { sidebarSections: sections, mittr: { voiceStepCap: 3 } });
  await seed(dataDir);
  const saved = await read(dataDir, 'settings.json');
  assert.equal(saved.sidebarSections[0].name, 'Working now');
  assert.deepEqual(saved.sidebarSections.slice(1, 3), sections);
  assert.deepEqual(saved.sidebarSections[0].filter.states, ['running']);
  assert.equal(saved.sidebarSections[0].claims, false);
  assert.equal(saved.sidebarSections[0].hideWhenEmpty, true);
  assert.equal(saved.mittr.runningSectionSeeded, true);
  assert.equal(saved.mittr.voiceStepCap, 3);
  await seed(dataDir);
  assert.deepEqual(await read(dataDir, 'settings.json'), saved);
});

test('does not restore a deleted section or undo a rename or move', async (t) => {
  const dataDir = await fixture(t);
  await seed(dataDir);
  const saved = await read(dataDir, 'settings.json');
  assert.ok(Array.isArray(saved.sidebarSections));
  const section = { ...saved.sidebarSections.shift(), name: 'My running chats' };
  saved.sidebarSections.push(section);
  await write(dataDir, 'settings.json', saved);
  await seed(dataDir);
  assert.deepEqual(await read(dataDir, 'settings.json'), saved);
  saved.sidebarSections.pop();
  await write(dataDir, 'settings.json', saved);
  await seed(dataDir);
  assert.deepEqual(await read(dataDir, 'settings.json'), saved);
});

test('uses the saved profile rather than stale legacy sections and follows its language', async (t) => {
  for (const [locale, name] of [['th', '\u0e01\u0e33\u0e25\u0e31\u0e07\u0e17\u0e33\u0e07\u0e32\u0e19'], ['en', 'Working now'], ['ja', 'Working now']]) {
    const dataDir = await fixture(t, { locale: 'en', sidebarSections: [{ kind: 'builtin', id: 'chats' }] });
    const sections = [{ kind: 'builtin', id: 'projects' }, { kind: 'builtin', id: 'pages' }];
    const fields = { locale: { value: locale, updatedAt: 1 }, sidebarSections: { value: sections, updatedAt: 2 }, defaultAgent: { value: 'plan', updatedAt: 3 } };
    await write(dataDir, 'preferences.json', { version: 1, fields });
    await seed(dataDir);
    const saved = await read(dataDir, 'preferences.json');
    assert.equal(saved.fields.sidebarSections.value[0].name, name);
    assert.deepEqual(saved.fields.sidebarSections.value.slice(1, 3), sections);
    assert.deepEqual(saved.fields.defaultAgent, fields.defaultAgent);
    assert.deepEqual(saved.fields.locale, fields.locale);
    assert.deepEqual((await read(dataDir, 'settings.json')).sidebarSections, saved.fields.sidebarSections.value);
  }
});

test('a legacy Thai profile and a fresh profile receive complete builtins after the seed', async (t) => {
  for (const settings of [{ locale: 'th' }, {}]) {
    const dataDir = await fixture(t, settings);
    await seed(dataDir);
    const saved = await read(dataDir, 'settings.json');
    assert.equal(saved.sidebarSections?.[0].name, settings.locale === 'th' ? '\u0e01\u0e33\u0e25\u0e31\u0e07\u0e17\u0e33\u0e07\u0e32\u0e19' : 'Working now');
    assert.deepEqual(saved.sidebarSections.slice(1).map(({ id }) => id), ['pages', 'chats', 'pinned', 'work', 'projects']);
  }
});

test('does not overwrite unreadable preferences or mark the seed complete', async (t) => {
  const dataDir = await fixture(t);
  await fs.writeFile(path.join(dataDir, 'preferences.json'), '{broken');
  await assert.rejects(async () => seed(dataDir));
  assert.deepEqual(await read(dataDir, 'settings.json'), {});
});

test('does not re-add a section deleted from the saved profile on a later start', async (t) => {
  const dataDir = await fixture(t);
  await write(dataDir, 'preferences.json', { version: 1, fields: {} });
  await seed(dataDir);
  const preferences = await read(dataDir, 'preferences.json');
  assert.equal(preferences.fields.sidebarSections.value[0].name, 'Working now');
  preferences.fields.sidebarSections.value.shift();
  await write(dataDir, 'preferences.json', preferences);
  await seed(dataDir);
  assert.deepEqual(await read(dataDir, 'preferences.json'), preferences);
});

test('does not discard an existing section when the upstream custom-section limit is reached', async (t) => {
  const sections = Array.from({ length: 24 }, (_, index) => ({ kind: 'custom', id: `custom-${index}`, name: `Section ${index}` }));
  const dataDir = await fixture(t, { sidebarSections: sections });
  await assert.rejects(seed(dataDir), /24 custom section slots/);
  assert.deepEqual(await read(dataDir, 'settings.json'), { sidebarSections: sections });
});

test('finishes a partially saved seed without adding a duplicate', async (t) => {
  const dataDir = await fixture(t);
  await write(dataDir, 'preferences.json', { version: 1, fields: {} });
  await seed(dataDir);
  const preferences = await read(dataDir, 'preferences.json');
  await write(dataDir, 'settings.json', {});
  await seed(dataDir);
  assert.deepEqual((await read(dataDir, 'settings.json')).sidebarSections, preferences.fields.sidebarSections.value);
});
