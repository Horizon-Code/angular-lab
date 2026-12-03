# Routes and menu from the manifest

**Rule (routing ownership):** the root shell owns the first URL segment, each area shell owns the second, each product owns everything below. Which areas and products exist is **configuration**, not code: a host builds its routes and its navigation from its manifest. Adding an area or a product changes a manifest, never another team's code.

Found in practice: a lab spike showed both shells hard-coding their first-level routes and menu, so adding an area meant changing and redeploying the root shell — the opposite of independent deployment.

## Manifest with route metadata

Keep the federation part (`name → remoteEntry URL`) and add, next to it, what the host needs to build routes and menu:

```json
{
  "remotes": {
    "retail-shell": { "entry": "https://cdn.example.com/retail-shell/remoteEntry.json", "path": "retail", "label": "Retail", "order": 1 }
  }
}
```

The host reads it once at startup (before bootstrap, or through `provideAppInitializer`), passes the plain `name → entry` map to federation, and exposes the route metadata through a small service.

## Building the routes

```ts
export function routesFromManifest(entries: readonly RemoteEntryMeta[]): Routes {
  return entries.map((e) => ({
    path: e.path,
    title: e.label,
    // The entry comes from this host's manifest: an area shell's products are not in the
    // bootstrapped app's manifest, so the helper must register them with initRemoteEntry.
    loadChildren: () => loadRemoteRoutes({ remoteName: e.name, area: e.label, remoteEntry: async () => e.entry }),
  }));
}
```

Add the generated routes before the host's own fallback (`**`). The menu iterates the same metadata, sorted by `order`, so routes and menu cannot drift apart.

## Guard rails

- Validate the manifest at startup (unique paths, no empty labels); an invalid entry is skipped and logged, not fatal.
- A path in the manifest is a URL segment only: no `/`, no parameters.
- Areas the user may not see are filtered by the area's own authorisation, not by hiding menu items alone.
