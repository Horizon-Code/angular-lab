#!/usr/bin/env node
// Claude Code Stop / SubagentStop hook — a sensor with a guardrail behind it.
//
// When an agent says it is done, run the checks the project declared in
// factory.checks.json. Failures 1 and 2 send the output back to the agent
// (exit 2 keeps it working). Failure 3 sets a PARTIAL block: no edits, no push,
// no PR, and the reviewer is asked to diagnose. If the reviewer grants one extra
// attempt and it fails, the block becomes TOTAL and only a person can lift it.
// The guardrail that enforces the blocks is guard.mjs (PreToolUse).
//
// Only changes count: if the tree (HEAD + diff + untracked files) is the same as
// at the last check, nothing is re-run. A red baseline (the merge-base with the
// default branch, untouched) is never counted against the agent, so
// question-and-answer turns cost nothing; but stopping again on unchanged red
// work does not get the agent out either.
// There is one block per workspace (not per branch).
import {
  LOCK_CLI,
  MAX_ATTEMPTS,
  clearLock,
  currentBranch,
  formatFailures,
  getAttempts,
  getLastCheck,
  baselineCommit,
  logSensorEvent,
  projectDir,
  readChecks,
  readHookInput,
  readLock,
  runChecks,
  saveEvidence,
  setAttempts,
  setLastCheck,
  treeFingerprint,
  writeLock,
} from './lib/state.mjs';

const input = readHookInput();
const dir = projectDir(input);

const keepWorking = (message) => {
  process.stderr.write(message.trimEnd() + '\n');
  process.exit(2);
};
const letStop = (message) => {
  if (message) process.stderr.write(message.trimEnd() + '\n');
  process.exit(0);
};

// On SubagentStop only the implementer is held to the checks; reviewer and tester
// finishing is not an attempt to deliver code.
if (input.hook_event_name === 'SubagentStop' && input.agent_type && input.agent_type !== 'implementer') letStop();

const cfg = readChecks(dir);
if (!cfg) letStop(`Factory stop hook: no factory.checks.json in ${dir}; nothing was checked. Run .factory/scripts/install.sh or declare your checks.`);
if (cfg.checks.length === 0) {
  letStop(`Factory stop hook: factory.checks.json declares no checks${cfg.invalid ? ' (the file is not valid)' : ''}; nothing was checked. Declare lint, architecture and fast tests there.`);
}

const branch = currentBranch(dir);
const lock = readLock(dir);

if (lock?.level === 'total') {
  letStop(`TOTAL BLOCK on ${lock.branch}: ${lock.reason}\nEdits, push and PRs are blocked. Only a person can lift it, outside the agent:\n  ${LOCK_CLI} unlock --cause agent|spec|sensor --note "<why>"`);
}

if (lock?.level === 'partial' && lock.phase === 'awaiting-diagnosis') {
  if (input.stop_hook_active) letStop(`PARTIAL BLOCK still waiting for the reviewer's diagnosis (${lock.evidence}).`);
  keepWorking(
    `PARTIAL BLOCK: the checks failed ${MAX_ATTEMPTS} times. Do not edit. Ask the reviewer subagent to diagnose with the evidence in ${lock.evidence}, then record its verdict:\n` +
      `  ${LOCK_CLI} diagnose --verdict fix --note "<the fix to try>"     (one extra attempt)\n` +
      `  ${LOCK_CLI} diagnose --verdict no-fix --note "<why>"            (total block)\n` +
      `  ${LOCK_CLI} diagnose --verdict spec-or-sensor --note "<why>"    (total block: an agent does not relax its own rules)`,
  );
}

const tree = treeFingerprint(dir, [cfg.sensorLog], baselineCommit(dir, branch));
const last = getLastCheck(dir, branch);
if (last?.fp === tree.fp) {
  if (last.ok || !last.counted) letStop();
  if (lock?.phase === 'extra-attempt') letStop('Nothing changed since the reviewer granted the extra attempt; it is still unused.');
  if (input.stop_hook_active) letStop(`Factory checks still failing (${last.names}); nothing changed since the last check.`);
  keepWorking(`Factory checks are still failing (${last.names}) and nothing changed since the last check. Fix them before finishing.`);
}

const result = runChecks(dir, cfg);
const counted = !result.ok && !tree.pristine;
setLastCheck(dir, branch, { fp: tree.fp, ok: result.ok, counted, names: result.failed.map((f) => f.name).join(', '), at: new Date().toISOString() });

if (result.ok) {
  setAttempts(dir, branch, 0);
  if (lock) {
    clearLock(dir);
    logSensorEvent(dir, cfg, `${branch} · extra attempt passed · partial block lifted`);
    letStop('Factory checks passed on the extra attempt. Partial block lifted.');
  }
  letStop();
}

const names = result.failed.map((f) => f.name).join(', ');
const output = formatFailures(result.failed);

if (lock?.phase === 'extra-attempt') {
  const evidence = saveEvidence(dir, branch, result.failed);
  writeLock(dir, { ...lock, level: 'total', phase: 'human', reason: `extra attempt failed (${names})`, evidence, updatedAt: new Date().toISOString() });
  logSensorEvent(dir, cfg, `${branch} · extra attempt failed: ${names} · TOTAL block · evidence: ${evidence}`);
  letStop(`TOTAL BLOCK: the extra attempt failed.\n${output}\n\nOnly a person can lift it: ${LOCK_CLI} unlock --cause agent|spec|sensor --note "<why>"`);
}

if (tree.pristine) {
  letStop(`Factory checks fail on the baseline code, before any change by the agent (${names}). Not counted against it.\n${output}`);
}

const attempt = getAttempts(dir, branch) + 1;
setAttempts(dir, branch, attempt);

if (attempt < MAX_ATTEMPTS) {
  keepWorking(`Factory checks failed (attempt ${attempt} of ${MAX_ATTEMPTS}). Fix them before finishing; do not weaken a check to make it pass.\n\n${output}`);
}

const evidence = saveEvidence(dir, branch, result.failed);
writeLock(dir, {
  level: 'partial',
  phase: 'awaiting-diagnosis',
  branch,
  reason: `checks failed ${MAX_ATTEMPTS} times (${names})`,
  evidence,
  createdAt: new Date().toISOString(),
});
logSensorEvent(dir, cfg, `${branch} · ${MAX_ATTEMPTS} failed attempts: ${names} · PARTIAL block · evidence: ${evidence}`);
keepWorking(
  `PARTIAL BLOCK: the checks failed ${MAX_ATTEMPTS} times. Edits, push and PRs are now blocked.\n${output}\n\n` +
    `Next: ask the reviewer subagent to diagnose (evidence in ${evidence}). It records its verdict with ${LOCK_CLI} diagnose --verdict fix|no-fix|spec-or-sensor --note "...".`,
);
