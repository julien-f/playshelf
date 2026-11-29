'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '../scripts/merge.js');

// A repo on main with a `feat` worktree one commit ahead.
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const main = path.join(root, 'main');
  const wt = path.join(root, 'feat');
  const env = { ...process.env, METRICS_DIR: root, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t' };
  Object.assign(env, { GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const run = (cwd, ...args) => spawnSync('node', [SCRIPT, ...args], { cwd, env, encoding: 'utf8' });
  fs.mkdirSync(main);
  git(main, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(main, 'a'), 'a\n');
  git(main, 'add', '.');
  git(main, 'commit', '-qm', 'base');
  git(main, 'worktree', 'add', '-q', '-b', 'feat', wt);
  fs.writeFileSync(path.join(wt, 'b'), 'b\n');
  git(wt, 'add', '.');
  git(wt, 'commit', '-qm', 'feature');
  return { main, wt, git, run };
}

test('merge: start merges in the worktree, finish fast-forwards main and cleans up', (t) => {
  const { main, wt, git, run } = setup(t);

  assert.equal(run(main, 'start', 'feat').status, 0);
  assert.equal(git(wt, 'branch', '--show-current'), 'feat-merge');
  assert.equal(git(main, 'status', '--porcelain'), '', 'nothing pending in the main checkout');
  fs.writeFileSync(path.join(wt, 'CHANGELOG.md'), 'entry\n');
  git(wt, 'add', '.');
  git(wt, 'commit', '-qm', 'Merge feat');
  const finished = run(main, 'finish', 'feat');

  assert.equal(finished.status, 0, finished.stderr);
  assert.equal(git(main, 'log', '-1', '--format=%s %p').split(' ').length, 4, 'a merge commit with two parents');
  assert.ok(fs.existsSync(path.join(main, 'CHANGELOG.md')));
  assert.ok(!fs.existsSync(wt));
  assert.equal(git(main, 'branch', '--list', 'feat*'), '');
});

test('merge: start reinstalls dependencies only when main changed the lockfile', (t) => {
  const { main, wt, git } = setup(t);
  // A fake npm on PATH records where it ran instead of installing.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-bin-'));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  const log = path.join(bin, 'calls');
  fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\necho "$PWD $*" >> ${log}\n`, { mode: 0o755 });
  const PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  const startWith = () => spawnSync('node', [SCRIPT, 'start', 'feat'], { cwd: main, env: { ...process.env, PATH } });

  assert.equal(startWith().status, 0);
  assert.ok(!fs.existsSync(log), 'no lockfile change, no install');
  git(wt, 'merge', '--abort');
  git(wt, 'switch', '-q', 'feat');
  git(wt, 'branch', '-qD', 'feat-merge');

  fs.writeFileSync(path.join(main, 'package-lock.json'), '{}\n');
  git(main, 'add', '.');
  git(main, 'commit', '-qm', 'lock');
  const started = startWith();

  assert.equal(started.status, 0, started.stderr?.toString());
  assert.equal(fs.readFileSync(log, 'utf8'), `${fs.realpathSync(wt)} ci --no-fund --no-audit\n`);
});

test('merge: finish refuses a merge still pending', (t) => {
  const { main, git, run } = setup(t);
  run(main, 'start', 'feat');

  const finished = run(main, 'finish', 'feat');

  assert.equal(finished.status, 1);
  assert.match(finished.stderr, /still pending/);
  assert.equal(git(main, 'log', '-1', '--format=%s'), 'base');
});

test('merge: usage on bad arguments', () => {
  const r = spawnSync('node', [SCRIPT, 'merge'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^Usage:/);
});

test('merge: finish refuses a fast-forward in place of the merge commit', (t) => {
  const { main, wt, git, run } = setup(t);
  run(main, 'start', 'feat');
  git(wt, 'merge', '--abort');
  git(wt, 'merge', '-q', '--ff-only', 'feat');

  const finished = run(main, 'finish', 'feat');

  assert.equal(finished.status, 1);
  assert.match(finished.stderr, /isn't the merge/);
  assert.equal(git(main, 'log', '-1', '--format=%s'), 'base');
});

test('merge: finish leaves main alone while the worktree has changes left', (t) => {
  const { main, wt, git, run } = setup(t);
  run(main, 'start', 'feat');
  git(wt, 'commit', '-qm', 'Merge feat');
  fs.writeFileSync(path.join(wt, 'stray'), 'x\n');

  const finished = run(main, 'finish', 'feat');

  assert.equal(finished.status, 1);
  assert.equal(git(main, 'log', '-1', '--format=%s'), 'base');
});
