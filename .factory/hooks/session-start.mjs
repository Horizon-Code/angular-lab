#!/usr/bin/env node
// Claude Code SessionStart hook: remember the commit the session started from,
// before any agent acts. The stop hook measures the agent's work against it, so
// committing before stopping can never make failing work look like the baseline.
// On "resume" and "compact" the recorded baseline is kept.
import { projectDir, readHookInput, recordSessionBaseline } from './lib/state.mjs';

const input = readHookInput();
const keep = input.source === 'resume' || input.source === 'compact';
recordSessionBaseline(projectDir(input), { keepExisting: keep });
process.exit(0);
