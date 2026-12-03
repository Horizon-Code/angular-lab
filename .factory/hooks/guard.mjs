#!/usr/bin/env node
// Claude Code PreToolUse hook — the guardrail.
//
// Always: agents may not touch the factory's runtime state (.factory/state),
// change the sensors that judge them (factory.checks.json, .factory/, the hooks
// in .claude/settings.json, plus any protectedPaths the project declares), or
// lift a block themselves.
// While a block exists (see stop.mjs):
//   partial, awaiting diagnosis → no edits, no push, no PR
//   partial, extra attempt      → edits allowed (one attempt), still no push or PR
//   total                       → no edits, no push, no PR; only a person unlocks
//
// Denials are returned as JSON with a reason the model can read and act on.
// Bash is inspected with patterns, which is best effort: a determined agent can
// write a file in ways no pattern catches. CI with branch protection is the
// independent backstop.
import { relative, resolve } from 'node:path';
import { LOCK_CLI, STATE_DIR, projectDir, readChecks, readHookInput, readLock } from './lib/state.mjs';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

const PUSH_OR_PR = [
  /\bgit\b[^|;&\n]*\bpush\b/,
  /\bgh\s+pr\s+(?:create|merge|ready|reopen)\b/,
  /\bgh\s+api\b[^\n]*\/pulls\b/,
  /\bhub\s+pull-request\b/,
];

// Shell writes that count as editing the working tree. Best effort.
const SHELL_WRITES = [
  /(?<![0-9&=-])>>?\s*(?!\/dev\/null\b|&)[^\s|&;]+/, // > file, >> file (not 2>&1, /dev/null, =>, ->)
  /\bsed\s+(?:-\S+\s+)*-i/,
  /\bperl\s+(?:-\S+\s+)*-i/,
  /\btee\b/,
  /\b(?:rm|mv|cp|touch|truncate|install|ln|mkdir|rmdir|chmod|patch|dd)\b/,
  /\bgit\s+(?:checkout|restore|apply|am|reset|stash(?!\s+(?:list|show)\b)|clean|rm|mv|revert|cherry-pick|merge|rebase|pull)\b/,
  /\b(?:node|python3?|ruby|deno|bun)\b[^\n]*\b(?:writeFile|appendFile|open\([^)]*['"][wa]|unlink|rmSync|renameSync)/,
  /\s--(?:fix|write)\b/,
];

const input = readHookInput();
const tool = input.tool_name ?? '';
const toolInput = input.tool_input ?? {};
const command = typeof toolInput.command === 'string' ? toolInput.command : '';

function deny(reason) {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }) + '\n',
  );
  process.exit(0);
}

const touchesState = (text) => typeof text === 'string' && text.replaceAll('\\', '/').includes(STATE_DIR);
const dir = projectDir(input);
const lock = readLock(dir);


// 1. The lock CLI. Only an exact, single call is recognised: no chaining, pipes,
//    redirects or substitutions can ride along with it.
const SHELL_META = /[;&|<>`]|\$\(/;
const quotedNote = `(?:"[^"\\\\\`$]*"|'[^']*')`;
const STATUS_CALL = /^\s*node\s+(?:\S*\/)?factory-lock(?:\.mjs)?\s+status\s*$/;
const DIAGNOSE_CALL = new RegExp(
  `^\\s*node\\s+(?:\\S*\\/)?factory-lock(?:\\.mjs)?\\s+diagnose\\s+--verdict\\s+(?:fix|no-fix|spec-or-sensor)\\s+--note\\s+${quotedNote}\\s*$`,
);
const withoutNote = (cmd) => cmd.replace(new RegExp(quotedNote, 'g'), '""');

if (tool === 'Bash' && /factory-lock(?:\.mjs)?\s+(?:status|diagnose|unlock)\b/.test(command)) {
  const single = !SHELL_META.test(withoutNote(command));
  if (single && STATUS_CALL.test(command)) process.exit(0);
  if (/\bdiagnose\b/.test(command) && !/\bunlock\b/.test(command)) {
    if (single && DIAGNOSE_CALL.test(command) && input.agent_type === 'reviewer' && lock?.phase === 'awaiting-diagnosis') process.exit(0);
    deny(
      `Only the reviewer subagent can record a diagnosis, as a single command on its own (no chaining), and only while a partial block is waiting for one${lock ? '' : ' (there is no block now)'}.`,
    );
  }
  if (/\bunlock\b/.test(command)) {
    deny('Agents cannot lift a factory block. A person runs the unlock command in their own terminal and classifies the cause (agent / spec / sensor). Stop and report what failed.');
  }
}

// 2. The runtime state and the sensors are off-limits to agents (reading them is fine).
const DEFAULT_PROTECTED = ['factory.checks.json', 'factory.provocations.json', 'factory.domain.json', 'factory.federation.json', 'factory.levels.json', 'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', '.factory/', '.claude/settings.json', '.claude/settings.local.json'];
const declared = readChecks(dir)?.protectedPaths ?? [];
const PROTECTED = [...DEFAULT_PROTECTED, ...declared];
const norm = (p) => p.replaceAll('\\', '/');
const isProtected = (rel) => PROTECTED.some((p) => (p.endsWith('/') ? `${rel}/`.startsWith(p) : rel === p));
const relToProject = (file) => norm(relative(dir, resolve(dir, file)));

for (const key of ['file_path', 'notebook_path']) {
  if (EDIT_TOOLS.has(tool) && typeof toolInput[key] === 'string') {
    const rel = relToProject(toolInput[key]);
    if (touchesState(rel)) deny(`${STATE_DIR}/ holds the factory's attempt counter and block; agents cannot modify it.`);
    if (isProtected(rel)) {
      deny(`${rel} is a sensor or its configuration. Agents do not change the rules that judge them; if it is wrong, stop and say so — a person changes it.`);
    }
  }
}
if (tool === 'Bash' && touchesState(command)) {
  deny(`${STATE_DIR}/ holds the factory's attempt counter and block; agents cannot touch it from the shell. To read the evidence, use the Read tool.`);
}
if (tool === 'Bash' && SHELL_WRITES.some((re) => re.test(command)) && PROTECTED.some((p) => norm(command).includes(p.replace(/\/$/, '')))) {
  deny('This command looks like it changes a sensor or its configuration (factory.checks.json, .factory/, .claude/settings*.json or a declared protected path). Agents do not change the rules that judge them; a person does.');
}

if (!lock) process.exit(0);

const where = `${lock.level.toUpperCase()} BLOCK on ${lock.branch}: ${lock.reason}.`;
const howToLeave =
  lock.level === 'total'
    ? `Only a person can lift it, outside the agent: ${LOCK_CLI} unlock --cause agent|spec|sensor --note "<why>". Stop and report.`
    : lock.phase === 'awaiting-diagnosis'
      ? `The reviewer must diagnose first (evidence in ${lock.evidence}).`
      : 'Finish the single extra attempt; push and PRs reopen only when the checks pass.';
const editsAllowed = lock.level === 'partial' && lock.phase === 'extra-attempt';

// 3. Push and PRs are blocked by any lock.
if (tool === 'Bash' && PUSH_OR_PR.some((re) => re.test(command))) deny(`${where} Push and pull requests are blocked. ${howToLeave}`);

// 4. Edits are blocked unless the reviewer granted the extra attempt.
if (!editsAllowed) {
  if (EDIT_TOOLS.has(tool)) deny(`${where} Edits are blocked. ${howToLeave}`);
  if (tool === 'Bash' && SHELL_WRITES.some((re) => re.test(command))) {
    deny(`${where} This command looks like it changes files, which is blocked. Read-only commands (tests, git status, git diff) are allowed. ${howToLeave}`);
  }
}

process.exit(0);
