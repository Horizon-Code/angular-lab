#!/usr/bin/env node
// Provoked violations: a sensor needs its own test.
//
// For every provocation the project declares in factory.provocations.json, copy
// the workspace to a temporary folder, apply a change that breaks one rule, run
// the sensor and require that it FAILS for the expected reason. Before that, run
// every sensor on the untouched code and require that it PASSES.
//
// The factory's universal rules must each have at least one provocation:
//   app-imports-app          an app never imports another app
//   domain-is-pure           the domain depends on nothing but domain code (Sheriff)
//   domain-has-no-framework  no Angular/RxJS/NgRx, browser APIs or unapproved packages (lint)
//   test-support-not-in-prod test support never reaches production code
//
// Usage (from the workspace root): node .factory/sensors/provoke.mjs [factory.provocations.json]
import { spawnSync, execSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const UNIVERSAL_RULES = ['app-imports-app', 'domain-is-pure', 'domain-has-no-framework', 'test-support-not-in-prod'];
export const ARCHITECTURE_TABLES = ['sheriff.config.ts', 'sheriff.config.js'];

/** Validates a provocations document; returns a list of problems (empty = valid). */
export function validate(doc, { root } = {}) {
  const problems = [];
  if (root && !ARCHITECTURE_TABLES.some((f) => existsSync(join(root, f)))) {
    problems.push('No architecture table: declare sheriff.config.ts (start from .factory/templates/sheriff.config.ts).');
  }
  const list = Array.isArray(doc?.provocations) ? doc.provocations : null;
  if (!list) return [...problems, 'factory.provocations.json must have a "provocations" list.'];
  list.forEach((p, i) => {
    const where = `provocation ${i + 1}${p?.id ? ` (${p.id})` : ''}`;
    for (const key of ['id', 'rule', 'origin', 'file', 'sensor', 'expect']) {
      if (typeof p?.[key] !== 'string' || !p[key].trim()) problems.push(`${where}: "${key}" is required.`);
    }
    if (typeof p?.append !== 'string' && typeof p?.create !== 'string') problems.push(`${where}: give "append" (add to an existing file) or "create" (new file).`);
    if (typeof p?.expect === 'string') {
      try {
        new RegExp(p.expect);
      } catch {
        problems.push(`${where}: "expect" is not a valid regular expression.`);
      }
    }
    if (/^\s*npx\s+(?!--no\b)/.test(p?.sensor ?? '')) {
      problems.push(`${where}: run the sensor through an npm script or "npx --no --"; a bare npx downloads an unrelated package if the real one is missing.`);
    }
    if (root && typeof p?.append === 'string' && typeof p?.file === 'string' && !existsSync(join(root, p.file))) {
      problems.push(`${where}: ${p.file} does not exist.`);
    }
  });
  for (const rule of UNIVERSAL_RULES) {
    if (!list.some((p) => p?.universal === rule)) problems.push(`No provocation for the universal rule "${rule}" (add one with "universal": "${rule}").`);
  }
  return problems;
}

function workspaceFiles(root) {
  try {
    return execSync('git ls-files -co --exclude-standard -z', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
      .split('\0')
      .filter(Boolean);
  } catch {
    const out = [];
    const walk = (rel) => {
      for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
        if (['node_modules', '.git', 'dist', '.angular'].includes(e.name)) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(r);
        else out.push(r);
      }
    };
    walk('');
    return out;
  }
}

/** A throwaway copy of the workspace; node_modules is linked, not copied. */
function copyWorkspace(root, files) {
  const copy = mkdtempSync(join(tmpdir(), 'provoke-'));
  for (const f of files) {
    if (!existsSync(join(root, f))) continue;
    mkdirSync(dirname(join(copy, f)), { recursive: true });
    cpSync(join(root, f), join(copy, f));
  }
  if (existsSync(join(root, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'), 'dir');
  return copy;
}

function runSensor(cwd, command) {
  const res = spawnSync(command, { cwd, shell: true, encoding: 'utf8', timeout: 10 * 60 * 1000 });
  const timedOut = res.status === null ? '\n[provoke] the sensor did not finish (timeout or signal).' : '';
  return { code: res.status, output: `${res.stdout ?? ''}${res.stderr ?? ''}${timedOut}` };
}

export function provoke(root, doc) {
  const results = [];
  const sensors = [...new Set(doc.provocations.map((p) => p.sensor))];
  const clean = sensors.map((command) => ({ command, ...runSensor(root, command) }));
  const files = workspaceFiles(root);
  for (const p of doc.provocations) {
    const copy = copyWorkspace(root, files);
    try {
      const target = join(copy, p.file);
      if (typeof p.create === 'string') {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, p.create);
      } else {
        appendFileSync(target, `\n${p.append}\n`);
      }
      const { code, output } = runSensor(copy, p.sensor);
      const reason = new RegExp(p.expect).test(output);
      results.push({ ...p, caught: code !== 0 && reason, code, reason, output });
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  }
  return { clean, results };
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('provoke.mjs')) {
  const root = process.cwd();
  const file = resolve(process.argv[2] ?? 'factory.provocations.json');
  if (!existsSync(file)) {
    console.error(`No ${file}. Declare your provocations (start from .factory/templates/factory.provocations.json).`);
    process.exit(1);
  }
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const problems = validate(doc, { root });
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    process.exit(1);
  }
  const { clean, results } = provoke(root, doc);
  let failed = false;
  for (const c of clean) {
    if (c.code !== 0) {
      failed = true;
      console.error(`✗ sensor fails on the untouched code: ${c.command}\n${c.output.split('\n').slice(-30).join('\n')}`);
    } else console.log(`✓ clean code passes: ${c.command}`);
  }
  for (const r of results) {
    if (r.caught) console.log(`✓ caught  ${r.id} — ${r.rule}`);
    else {
      failed = true;
      const why = r.code === 0 ? 'the sensor PASSED' : `the sensor failed for another reason (no match for /${r.expect}/)`;
      console.error(`✗ MISSED  ${r.id} — ${r.rule}: ${why}\n${r.output.split('\n').slice(-30).join('\n')}`);
    }
  }
  console.log(`${results.filter((r) => r.caught).length}/${results.length} provocations caught.`);
  process.exit(failed ? 1 : 0);
}
