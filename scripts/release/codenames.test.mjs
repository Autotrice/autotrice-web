import assert from 'node:assert/strict';
import test from 'node:test';
import { appendRow, canonicalMineral, codenameFromTagMessage, MINERALS, parseRegistry, pickCodename } from './codenames.mjs';

const REGISTRY = `# Release codenames

| Version | Codename | Date |
| --- | --- | --- |
| 5.4.0 | - | 2026-12-10 |
| 5.5.0 | Azurite | 2026-12-19 |
`;

test('the mineral list has no duplicates', () => {
  assert.equal(new Set(MINERALS.map((m) => m.toLowerCase())).size, MINERALS.length);
});

test('parses the registry table, skipping the header', () => {
  assert.deepEqual(parseRegistry(REGISTRY), [
    { version: '5.4.0', codename: '', date: '2026-12-10' },
    { version: '5.5.0', codename: 'Azurite', date: '2026-12-19' },
  ]);
});

test('accepts an unused mineral in any case and returns its listed spelling', () => {
  assert.deepEqual(pickCodename('  malachite ', ['Azurite']), { codename: 'Malachite' });
  assert.equal(canonicalMineral('PYRITE'), 'Pyrite');
});

test('refuses a used name or one that is not a listed mineral', () => {
  assert.match(pickCodename('azurite', ['Azurite']).error, /already used/);
  assert.match(pickCodename('Kryptonite', []).error, /not on the mineral list/);
});

test('suggests the first unused mineral alphabetically', () => {
  assert.deepEqual(pickCodename('', []), { codename: 'Agate' });
  assert.deepEqual(pickCodename(undefined, ['Agate', '', 'alexandrite']), { codename: 'Amazonite' });
});

test('appends a row after the last table line', () => {
  const next = appendRow(REGISTRY, { version: '5.6.0', codename: 'Malachite', date: '2027-01-02' });
  assert.ok(next.endsWith('| 5.5.0 | Azurite | 2026-12-19 |\n| 5.6.0 | Malachite | 2027-01-02 |\n'));
  assert.throws(() => appendRow(REGISTRY, { version: '5.5.0', codename: 'Opal', date: 'x' }), /5\.5\.0/);
  assert.throws(() => appendRow(REGISTRY, { version: '5.6.0', codename: 'azurite', date: 'x' }), /azurite/);
});

test('reads the codename from a prod tag annotation', () => {
  assert.equal(codenameFromTagMessage('Promote @autotrice/web@5.6.0-beta.3 to production\n\nCodename: Malachite\n'), 'Malachite');
  assert.equal(codenameFromTagMessage('Promote x to production'), '');
});
