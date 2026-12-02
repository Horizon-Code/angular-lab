#!/usr/bin/env node
// The factory block, from the outside.
//
//   factory-lock status
//   factory-lock diagnose --verdict fix|no-fix|spec-or-sensor --note "..."   (reviewer)
//   factory-lock unlock --cause agent|spec|sensor --note "..."               (a person)
//
// guard.mjs makes sure only the reviewer subagent can run `diagnose` from inside
// Claude Code, and that no agent can run `unlock`. As a second, weaker layer,
// `unlock` refuses to run when Claude Code's environment marker is present.
import { parseArgs } from 'node:util';
import { clearLock, currentBranch, logSensorEvent, projectDir, readChecks, readLock, setAttempts, writeLock } from './lib/state.mjs';

const [command, ...rest] = process.argv.slice(2);
const { values } = parseArgs({
  args: rest,
  options: { verdict: { type: 'string' }, cause: { type: 'string' }, note: { type: 'string' } },
  strict: true,
});

const dir = projectDir();
const lock = readLock(dir);
const cfg = readChecks(dir);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function describe(l) {
  if (!l) return 'No factory block. Edits, push and PRs are allowed.';
  const lines = [`${l.level.toUpperCase()} block on ${l.branch} (${l.phase})`, `reason:   ${l.reason}`, `evidence: ${l.evidence}`];
  if (l.diagnosis) lines.push(`reviewer: ${l.diagnosis.verdict} — ${l.diagnosis.note}`);
  return lines.join('\n');
}

switch (command) {
  case 'status':
    console.log(describe(lock));
    break;

  case 'diagnose': {
    if (!lock || lock.phase !== 'awaiting-diagnosis') fail('There is no partial block waiting for a diagnosis.');
    const verdicts = ['fix', 'no-fix', 'spec-or-sensor'];
    if (!verdicts.includes(values.verdict)) fail(`--verdict must be one of: ${verdicts.join(', ')}`);
    if (!values.note?.trim()) fail('--note is required: say what you saw and, for "fix", what to change.');
    const diagnosis = { verdict: values.verdict, note: values.note.trim(), at: new Date().toISOString() };
    if (values.verdict === 'fix') {
      writeLock(dir, { ...lock, phase: 'extra-attempt', diagnosis });
      logSensorEvent(dir, cfg, `${lock.branch} · reviewer: fix · one extra attempt granted · ${diagnosis.note}`);
      console.log(`Extra attempt granted. Edits are open for ONE attempt; push and PRs stay blocked until the checks pass.\nReviewer's note for the implementer: ${diagnosis.note}`);
    } else {
      const reason = values.verdict === 'no-fix' ? 'reviewer sees no fix' : 'the fix would change the spec or relax a sensor';
      writeLock(dir, { ...lock, level: 'total', phase: 'human', reason, diagnosis });
      logSensorEvent(dir, cfg, `${lock.branch} · reviewer: ${values.verdict} · TOTAL block · ${diagnosis.note}`);
      console.log(`TOTAL block: ${reason}. A person has to decide. Stop and report.`);
    }
    break;
  }

  case 'unlock': {
    if (process.env.CLAUDECODE) fail('Refusing: this looks like a Claude Code session. A person lifts the block from their own terminal.');
    if (!lock) fail('There is no block to lift.');
    const causes = ['agent', 'spec', 'sensor'];
    if (!causes.includes(values.cause)) fail(`--cause must be one of: ${causes.join(', ')} (what was really wrong?)`);
    if (!values.note?.trim()) fail('--note is required: one line on what you found.');
    clearLock(dir);
    setAttempts(dir, lock.branch, 0);
    setAttempts(dir, currentBranch(dir), 0);
    logSensorEvent(dir, cfg, `${lock.branch} · unlocked by a person · cause: ${values.cause} · ${values.note.trim()}`);
    console.log(`Block lifted (cause: ${values.cause}). The attempt counter is back to 0.`);
    break;
  }

  default:
    fail('Usage: factory-lock status | diagnose --verdict fix|no-fix|spec-or-sensor --note "..." | unlock --cause agent|spec|sensor --note "..."');
}
