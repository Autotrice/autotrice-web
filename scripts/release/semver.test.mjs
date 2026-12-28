import assert from 'node:assert/strict';
import test from 'node:test';
import { bump, commitLevel, computeVersion, highestLevel, parseHeader, titleProblem } from './semver.mjs';

test('parses conventional headers', () => {
  assert.deepEqual(parseHeader('feat(game): add a thing (#12)'), {
    type: 'feat', scope: 'game', breaking: false, summary: 'add a thing (#12)',
  });
  assert.deepEqual(parseHeader('fix!: drop old servers'), {
    type: 'fix', scope: null, breaking: true, summary: 'drop old servers',
  });
  assert.equal(parseHeader('Take the card art off the sign-in screen (#398)'), null);
  assert.equal(parseHeader('feature(game): not a type'), null);
  assert.equal(parseHeader('feat(game):missing space'), null);
  assert.equal(parseHeader('feat(): empty scope'), null);
  assert.equal(parseHeader('Merge pull request #566 from Autotrice/release/2026-12-20'), null);
});

test('maps commits to bump levels', () => {
  assert.equal(commitLevel('feat(decks): x'), 'minor');
  assert.equal(commitLevel('fix(game): x'), 'patch');
  assert.equal(commitLevel('perf: x'), 'patch');
  assert.equal(commitLevel('docs: x'), 'none');
  assert.equal(commitLevel('refactor(game): x'), 'none');
  assert.equal(commitLevel('Move develop into main (#541)'), 'none');
  assert.equal(commitLevel('feat(protocol)!: require server protocol 3.2'), 'major');
  assert.equal(commitLevel('chore: x\n\nBREAKING CHANGE: the config moved'), 'major');
  assert.equal(commitLevel('fix: x\n\nBREAKING-CHANGE: y'), 'major');
  assert.equal(commitLevel('fix: x\n\nnot a BREAKING CHANGE: mid-line'), 'patch');
});

test('takes the highest level across commits', () => {
  assert.equal(highestLevel([]), 'none');
  assert.equal(highestLevel(['docs: a', 'fix: b', 'ci: c']), 'patch');
  assert.equal(highestLevel(['fix: b', 'feat: a']), 'minor');
  assert.equal(highestLevel(['feat: a', 'fix!: b']), 'major');
});

test('bumps versions', () => {
  assert.equal(bump('5.5.0', 'patch'), '5.5.1');
  assert.equal(bump('5.5.3', 'minor'), '5.6.0');
  assert.equal(bump('5.5.3', 'major'), '6.0.0');
  assert.equal(bump('5.5.3', 'none'), '5.5.3');
});

test('computes prod and pre-release versions', () => {
  const messages = ['fix(game): a', 'feat(rooms): b', 'docs: c'];
  assert.equal(computeVersion({ lastProd: '5.5.0', messages, channel: 'prod' }).version, '5.6.0');
  assert.equal(computeVersion({ lastProd: '5.5.0', messages, channel: 'beta' }).version, '5.6.0-beta.3');
  assert.equal(computeVersion({ lastProd: '5.5.0', messages, channel: 'dev' }).version, '5.6.0-dev.3');
});

test('no releasing commits: no prod version, pre-releases sit on the next patch', () => {
  const messages = ['docs: a', 'Merge branch develop'];
  assert.equal(computeVersion({ lastProd: '5.5.0', messages, channel: 'prod' }).version, null);
  assert.equal(computeVersion({ lastProd: '5.5.0', messages, channel: 'beta' }).version, '5.5.1-beta.2');
  assert.equal(computeVersion({ lastProd: '5.5.0', messages: [], channel: 'dev' }).version, '5.5.1-dev.0');
});

test('explains bad PR titles', () => {
  assert.equal(titleProblem('feat(game): ok'), null);
  assert.equal(titleProblem('ci(release)!: ok'), null);
  assert.match(titleProblem('feature(game): nope'), /"feature" is not a commit type/);
  assert.match(titleProblem('Fix the lobby'), /must look like "type\(scope\): summary"/);
});
