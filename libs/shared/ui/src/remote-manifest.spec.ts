import { describe, expect, it } from 'vitest';
import { availableRemotes, federationMap, parseHostManifest } from './remote-manifest';

describe('host manifest (routes and menu from configuration)', () => {
  const finance = { entry: 'http://localhost:4201/remoteEntry.json', path: 'finance', label: 'Finance', order: 1, items: ['Banking'] };

  it('keeps valid remotes, sorted by order, and announced ones without an entry', () => {
    const { manifest, problems } = parseHostManifest({
      remotes: { 'health-shell': { path: 'health', label: 'Health', order: 2 }, 'finance-shell': finance },
    });
    expect(problems).toEqual([]);
    expect(manifest.remotes.map((r) => r.name)).toEqual(['finance-shell', 'health-shell']);
    expect(availableRemotes(manifest).map((r) => r.name)).toEqual(['finance-shell']);
    expect(federationMap(manifest)).toEqual({ 'finance-shell': 'http://localhost:4201/remoteEntry.json' });
  });

  it('adding an industry is one more entry: nothing else changes', () => {
    const { manifest } = parseHostManifest({
      remotes: { 'finance-shell': finance, 'retail-shell': { entry: 'https://cdn.example.com/retail/remoteEntry.json', path: 'retail', label: 'Retail', order: 3 } },
    });
    expect(availableRemotes(manifest).map((r) => r.path)).toEqual(['finance', 'retail']);
  });

  it.each([
    [{ path: 'a/b', label: 'X' }, 'one URL segment'],
    [{ path: ':id', label: 'X' }, 'one URL segment'],
    [{ path: 'ok', label: ' ' }, '"label" is required'],
    [{ path: 'ok', label: 'X', entry: 'javascript:alert(1)' }, 'http(s) URL'],
    [{ path: 'ok', label: 'X', entry: 'not a url' }, 'http(s) URL'],
  ])('skips an invalid entry %j with a reason, and keeps the rest', (bad, reason) => {
    const { manifest, problems } = parseHostManifest({ remotes: { 'finance-shell': finance, 'bad-shell': bad } });
    expect(manifest.remotes.map((r) => r.name)).toEqual(['finance-shell']);
    expect(problems.join()).toContain(reason);
  });

  it('refuses a second remote on the same path', () => {
    const { manifest, problems } = parseHostManifest({
      remotes: { 'finance-shell': finance, 'other-shell': { ...finance, label: 'Other' } },
    });
    expect(manifest.remotes).toHaveLength(1);
    expect(problems.join()).toContain('already used');
  });

  it('a malformed file gives no remotes and says it is unavailable, instead of breaking the host', () => {
    expect(parseHostManifest(null).manifest).toEqual({ remotes: [], unavailable: true });
    expect(parseHostManifest({ 'finance-shell': 'http://x' }).manifest.unavailable).toBe(true);
    expect(parseHostManifest({ remotes: {} }).manifest.unavailable).toBeUndefined();
  });
});
