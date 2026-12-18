'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('record appends time-stamped rows that history reads back, oldest first; none yet reads as empty', () => {
  process.env.METRICS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'metrics-'));
  const { record, history } = require('../scripts/dev-metrics');
  assert.deepEqual(history('x'), []);
  record('x', { a: 1 });
  record('x', { a: 2 });
  const rows = history('x');
  assert.deepEqual(
    rows.map((r) => r.a),
    [1, 2],
  );
  assert.ok(!Number.isNaN(Date.parse(rows[0].at)));
  fs.rmSync(process.env.METRICS_DIR, { recursive: true });
  delete process.env.METRICS_DIR;
});

test('record still writes to the shared git dir once the worktree it was loaded from is gone', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'metrics-repo-'));
  const git = (...args) => execFileSync('git', args, { cwd: tmp, stdio: 'ignore' });
  git('init', '-q', '-b', 'main', 'main');
  git('-C', 'main', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
  git('-C', 'main', 'worktree', 'add', '-q', '../wt');
  fs.mkdirSync(path.join(tmp, 'wt/scripts'));
  for (const f of ['dev-metrics.js', 'git.js']) {
    fs.copyFileSync(path.join(__dirname, '../scripts', f), path.join(tmp, 'wt/scripts', f));
  }
  const script = `const { record } = require(${JSON.stringify(path.join(tmp, 'wt/scripts/dev-metrics.js'))});
    require('node:child_process').execFileSync('git', ['worktree', 'remove', '--force', ${JSON.stringify(path.join(tmp, 'wt'))}], { cwd: ${JSON.stringify(path.join(tmp, 'main'))} });
    record('merge', { step: 'finish' });`;
  execFileSync(process.execPath, ['-e', script], { cwd: tmp, stdio: 'ignore' });
  assert.match(fs.readFileSync(path.join(tmp, 'main/.git/dev-metrics/merge.jsonl'), 'utf8'), /"step":"finish"/);
  fs.rmSync(tmp, { recursive: true });
});
