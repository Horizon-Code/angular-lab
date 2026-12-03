// Reads and validates factory.levels.json for the smoke test of micro-frontend levels.
//
// {
//   "baseUrl": "http://localhost:4200",
//   "levels": [ { "name": "shell", "path": "/", "expectText": "Home" }, … ],           root first, deepest last
//   "sharedPackages": [ { "name": "@angular/core", "pattern": "angular_core" } ],        regex on loaded script paths
//   "remoteDown": [ { "remote": "area-shell", "requestPattern": "localhost:4201", "path": "/area",
//                     "expectFallbackText": "could not load", "expectStillText": "Home" } ],
//   "staleData": [ { "path": "/area/product", "storage": "session", "key": "…", "value": "…",
//                    "readyText": "…", "mustNotShowText": "…" } ]
// }
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

/** Returns a list of problems; empty means valid. */
export function validateLevels(cfg) {
  const problems = [];
  if (!nonEmpty(cfg?.baseUrl)) problems.push('"baseUrl" is required.');
  const levels = Array.isArray(cfg?.levels) ? cfg.levels : [];
  if (levels.length === 0) problems.push('"levels" must list at least the root level.');
  if (levels.length > 3) problems.push('More than three levels: the hierarchy allows root shell, area shell and product only.');
  levels.forEach((l, i) => {
    for (const k of ['name', 'path', 'expectText']) if (!nonEmpty(l?.[k])) problems.push(`levels[${i}].${k} is required.`);
  });
  const shared = Array.isArray(cfg?.sharedPackages) ? cfg.sharedPackages : [];
  if (shared.length === 0) problems.push('"sharedPackages" must list at least @angular/core with the pattern of its bundle.');
  shared.forEach((s, i) => {
    if (!nonEmpty(s?.name) || !nonEmpty(s?.pattern)) problems.push(`sharedPackages[${i}] needs "name" and "pattern".`);
    else {
      try {
        new RegExp(s.pattern);
      } catch {
        problems.push(`sharedPackages[${i}].pattern is not a valid regular expression.`);
      }
    }
  });
  const down = Array.isArray(cfg?.remoteDown) ? cfg.remoteDown : [];
  if (levels.length > 1 && down.length === 0) problems.push('"remoteDown" must cover at least one nested level: every level fails soft.');
  down.forEach((d, i) => {
    for (const k of ['remote', 'requestPattern', 'path', 'expectFallbackText', 'expectStillText']) if (!nonEmpty(d?.[k])) problems.push(`remoteDown[${i}].${k} is required.`);
  });
  (Array.isArray(cfg?.staleData) ? cfg.staleData : []).forEach((s, i) => {
    for (const k of ['path', 'key', 'value', 'readyText', 'mustNotShowText']) if (!nonEmpty(s?.[k])) problems.push(`staleData[${i}].${k} is required.`);
    if (!['session', 'local'].includes(s?.storage)) problems.push(`staleData[${i}].storage must be "session" or "local".`);
  });
  return problems;
}

export function readLevels(file) {
  const cfg = JSON.parse(readFileSync(resolve(file), 'utf8'));
  const problems = validateLevels(cfg);
  if (problems.length) throw new Error(`Invalid ${file}:\n- ${problems.join('\n- ')}`);
  return { remoteDown: [], staleData: [], ...cfg };
}
