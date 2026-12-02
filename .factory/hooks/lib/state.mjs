// Shared state of the factory hooks: checks file, attempt counter, lock file,
// evidence and sensor log. Everything lives in the target workspace.
//
//   factory.checks.json        declared by the project (committed)
//   .factory/state/            runtime state (git-ignored)
//     attempts.json            failed stop attempts per branch
//     last-check.json          fingerprint of the tree at the last check, per branch
//     session-baseline.json    HEAD when the session started (SessionStart hook)
//     lock.json                partial or total block, if any
//     evidence/<id>/           HEAD, diff and sensor output at the moment of a block
//   docs/sensor-log.md         one line per block or unlock (path configurable)
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

export const MAX_ATTEMPTS = 3;
export const CHECKS_FILE = 'factory.checks.json';
export const STATE_DIR = '.factory/state';
export const DEFAULT_SENSOR_LOG = 'docs/sensor-log.md';
export const LOCK_CLI = 'node .factory/hooks/factory-lock.mjs';

/** Reads the hook's JSON input from stdin; an empty stdin (manual run) gives {}. */
export function readHookInput() {
  try {
    const raw = readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/** The workspace root: Claude Code's project dir, else the git top level of cwd. */
export function projectDir(input = {}) {
  const start = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  try {
    return execSync('git rev-parse --show-toplevel', { cwd: start, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return start;
  }
}

export function currentBranch(dir) {
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'no-branch';
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

/** Returns { checks: [{name, command}], sensorLog, timeoutSeconds } or null if the file is missing. */
export function readChecks(dir) {
  const file = join(dir, CHECKS_FILE);
  if (!existsSync(file)) return null;
  const cfg = readJson(file, null);
  if (!cfg || !Array.isArray(cfg.checks)) return { checks: [], invalid: true, sensorLog: DEFAULT_SENSOR_LOG };
  return {
    checks: cfg.checks.filter((c) => c && typeof c.name === 'string' && typeof c.command === 'string'),
    sensorLog: typeof cfg.sensorLog === 'string' ? cfg.sensorLog : DEFAULT_SENSOR_LOG,
    protectedPaths: Array.isArray(cfg.protectedPaths) ? cfg.protectedPaths.filter((p) => typeof p === 'string') : [],
    timeoutSeconds: Number.isFinite(cfg.timeoutSeconds) ? cfg.timeoutSeconds : 300,
  };
}

const stateFile = (dir, name) => join(dir, STATE_DIR, name);

export function getAttempts(dir, branch) {
  return readJson(stateFile(dir, 'attempts.json'), {})[branch] ?? 0;
}

export function setAttempts(dir, branch, n) {
  const all = readJson(stateFile(dir, 'attempts.json'), {});
  if (n === 0) delete all[branch];
  else all[branch] = n;
  writeJson(stateFile(dir, 'attempts.json'), all);
}

function git(dir, cmd) {
  try {
    return execSync(cmd, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return '';
  }
}

/**
 * Fingerprint of what an agent could have changed: HEAD, the diff against it
 * and the untracked files (names and contents).
 * `ignore` leaves out files the factory itself writes (the sensor log).
 * `pristine`: HEAD is still the baseline and nothing is changed locally.
 */
/** Called by the SessionStart hook: the HEAD the session started from. */
export function recordSessionBaseline(dir, { keepExisting = false } = {}) {
  const file = stateFile(dir, 'session-baseline.json');
  if (keepExisting && existsSync(file)) return;
  const head = git(dir, 'git rev-parse HEAD').trim();
  if (head) writeJson(file, { head, at: new Date().toISOString() });
}

/**
 * The commit the agent's work is measured against: the HEAD the session started
 * from (SessionStart hook); without it, the merge-base with the default branch;
 * without that, the HEAD first seen on this branch.
 */
export function baselineCommit(dir, branch) {
  const session = readJson(stateFile(dir, 'session-baseline.json'), null);
  if (session?.head) return session.head;
  for (const ref of ['origin/HEAD', 'origin/main', 'main', 'origin/master', 'master']) {
    const base = git(dir, `git merge-base HEAD ${ref}`).trim();
    if (base) return base;
  }
  const seen = readJson(stateFile(dir, 'baseline.json'), {});
  if (!seen[branch]) {
    seen[branch] = git(dir, 'git rev-parse HEAD').trim();
    writeJson(stateFile(dir, 'baseline.json'), seen);
  }
  return seen[branch];
}

export function treeFingerprint(dir, ignore = [], baseline = '') {
  const head = git(dir, 'git rev-parse HEAD').trim();
  const exclude = ignore.map((p) => ` ':(exclude)${p}'`).join('');
  const diff = git(dir, `git diff HEAD --binary -- .${exclude}`);
  const untracked = git(dir, 'git ls-files --others --exclude-standard')
    .split('\n')
    .filter((f) => f && !ignore.includes(f))
    .sort();
  const hash = createHash('sha256').update(head).update('\0').update(diff);
  for (const f of untracked) {
    hash.update('\0' + f + '\0');
    try {
      hash.update(readFileSync(join(dir, f)));
    } catch {
      /* unreadable or a directory: the name is enough */
    }
  }
  return { fp: hash.digest('hex'), pristine: head === baseline && diff === '' && untracked.length === 0 };
}

export function getLastCheck(dir, branch) {
  return readJson(stateFile(dir, 'last-check.json'), {})[branch] ?? null;
}

export function setLastCheck(dir, branch, record) {
  const all = readJson(stateFile(dir, 'last-check.json'), {});
  all[branch] = record;
  writeJson(stateFile(dir, 'last-check.json'), all);
}

export function readLock(dir) {
  return readJson(stateFile(dir, 'lock.json'), null);
}

export function writeLock(dir, lock) {
  writeJson(stateFile(dir, 'lock.json'), lock);
}

export function clearLock(dir) {
  rmSync(stateFile(dir, 'lock.json'), { force: true });
}

/** Runs every check; returns { ok, failed: [{name, command, output}] }. */
export function runChecks(dir, cfg) {
  const failed = [];
  for (const { name, command } of cfg.checks) {
    try {
      execSync(command, { cwd: dir, stdio: 'pipe', encoding: 'utf8', timeout: cfg.timeoutSeconds * 1000 });
    } catch (error) {
      const output = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim().split('\n').slice(-60).join('\n');
      failed.push({ name, command, output: output || String(error.message) });
    }
  }
  return { ok: failed.length === 0, failed };
}

export function formatFailures(failed) {
  return failed.map((f) => `✗ ${f.name}\n$ ${f.command}\n${f.output}`).join('\n\n');
}

/** Saves HEAD, the working diff and the sensor output; returns the folder, relative to the workspace. */
export function saveEvidence(dir, branch, failed) {
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${branch.replace(/[^\w.-]+/g, '_')}`;
  const folder = stateFile(dir, join('evidence', id));
  mkdirSync(folder, { recursive: true });
  const git = (cmd) => {
    try {
      return execSync(cmd, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
    } catch {
      return '';
    }
  };
  writeFileSync(join(folder, 'head.txt'), git('git rev-parse HEAD') || 'no commit\n');
  writeFileSync(join(folder, 'diff.patch'), git('git diff HEAD') + '\n# untracked\n' + git('git ls-files --others --exclude-standard'));
  writeFileSync(join(folder, 'checks.txt'), formatFailures(failed) + '\n');
  return relative(dir, folder);
}

/** Appends one line to the project's sensor log. */
export function logSensorEvent(dir, cfg, line) {
  const file = join(dir, cfg?.sensorLog ?? DEFAULT_SENSOR_LOG);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '# Sensor log\n\nOne line per event: what a sensor caught, a block, or a human unlock.\n\n');
  }
  appendFileSync(file, `- ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · ${line}\n`);
}
