import { initFederation } from '@angular-architects/native-federation';

// Level 1 is the only app that initialises federation when the tree runs together. Its manifest
// says which industries exist, where they are deployed and the route and menu entry of each.
//
// Nothing shared (@angular/*, @lab/*) may be imported here: shared packages resolve through the
// import map that initFederation creates. So this file only reads the JSON and hands federation
// the name → entry map; the manifest is validated, and routes and menu built, after start-up
// (bootstrap.ts, with @lab/shared-ui).
fetch('federation.manifest.json')
  .then((response) => (response.ok ? response.json() : null))
  .catch(() => null)
  .then((raw: unknown) => {
    const remotes = (raw as { remotes?: Record<string, { entry?: unknown }> } | null)?.remotes ?? {};
    const entries = Object.fromEntries(
      // Only http(s) entries: the same rule parseHostManifest applies, so a rejected entry is never fetched.
      Object.entries(remotes).flatMap(([name, meta]) =>
        typeof meta?.entry === 'string' && /^https?:\/\//.test(meta.entry) ? [[name, meta.entry]] : [],
      ),
    );
    return initFederation(entries, { hostRemoteEntry: { url: './remoteEntry.json' } }).then((federation) =>
      import('./bootstrap').then((m) => m.bootstrap(federation, raw)),
    );
  })
  .catch((err) => console.error(err));
