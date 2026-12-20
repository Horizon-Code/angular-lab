# Native Federation v4, hierarchical

_Latest releases checked on npm in December 2026: `@angular-architects/native-federation` 22.3.0, `@softarc/native-federation` 4.12.0. The wiring below is the one running in angular-lab (22.2.x). v4 is based on import maps and resolves shared packages with semver compatibility._

## One runtime, shared through DI

Only the bootstrapped application initialises federation. When the tree runs together, that is the root shell; when an area shell runs alone, it is the area shell.

```ts
// projects/shell/src/main.ts — level 1
import { initFederation } from '@angular-architects/native-federation';

initFederation('federation.manifest.json', { hostRemoteEntry: { url: './remoteEntry.json' } })
  .then((federation) => import('./bootstrap').then((m) => m.bootstrap(federation)))
  .catch((err) => console.error(err));
```

```ts
// projects/shell/src/bootstrap.ts — hand the instance to Angular
export function bootstrap(federation: NativeFederationResult) {
  return bootstrapApplication(App, {
    ...appConfig,
    providers: [...appConfig.providers, { provide: FEDERATION, useValue: federation }],
  });
}
```

**`main.ts` imports nothing shared.** Shared libraries (`@angular/*`, workspace mappings such as `libs/shared/*`) resolve through the import map that `initFederation()` sets up, so a static import of one in `main.ts` — even indirectly, through a helper that reads the manifest — fails with "Unable to resolve specifier". Keep `main.ts` to plain code and `import('./bootstrap')` for everything else. (Found when the factory's smoke test first ran against a real build.)

`FEDERATION` is an `InjectionToken<NativeFederationResult>` in a shared library that every level may import (a contracts or util library; the loader helper usually lives next to it). A nested host never calls `initFederation()`: it injects the instance and registers the remotes it owns with `initRemoteEntry(url, name)`. Calling `initFederation()` a second time creates a second runtime, and "singletons" stop being single.

`main.ts` of a level-2 app runs only when it is bootstrapped alone (inside the tree, the root loads its `./routes`, not its `main.ts`), so it may initialise its own runtime for standalone mode:

```ts
// projects/<area>-shell/src/main.ts — runs only in standalone mode
initFederation({}, { hostRemoteEntry: { url: './remoteEntry.json' } }).then(/* bootstrap */);
```

## A manifest per host

- The root shell's manifest lists the area shells: `{ "<area>-shell": "https://…/remoteEntry.json" }`.
- Each area shell resolves its products from **its own** manifest (or a resolver it owns), not from the root's. Environments change URLs without rebuilding anything.
- No version numbers in remote URLs (independent deployment, Mezzalira rule 5).

## One helper loads every remote

```ts
export async function loadRemoteRoutes(options: { remoteName: string; area: string; remoteEntry?: () => Promise<string | undefined> }): Promise<Routes> {
  const federation = inject(FEDERATION);           // called from loadChildren: an injection context
  try {
    const entry = options.remoteEntry ? await options.remoteEntry() : undefined;
    const runtime = entry ? await federation.initRemoteEntry(entry, options.remoteName) : federation;
    const module = await runtime.loadRemoteModule<{ routes: Routes }>(options.remoteName, './routes');
    return module.routes;
  } catch (error) {
    console.error(`Remote "${options.remoteName}" failed to load`, error);
    return [{ path: '**', component: RemoteError, data: { area: options.area } }];  // fail soft
  }
}
```

Remotes expose only `./routes` in `federation.config.js`. Components, services and stores are not exposed: anything another micro needs goes through the URL, the backend, or a contract in `libs/shared/contracts`.

## Shared packages

- Share `@angular/*`, `rxjs`, `@ngrx/*` and `libs/shared/*` as singletons.
- Declare the version strategy in `factory.federation.json` (`exact` or `semver-major`); `shared-versions.mjs` checks it in CI.
- A platform service that holds state (session, language) is a singleton only if every level loads the same copy. The smoke test checks one copy of each shared package at runtime; do not assume it.
- A per-area service (e.g. each area's own authentication) is provided in that area shell's routes, not in `root`, so areas do not share an instance by accident.
- **The same for a product's HTTP services.** Inside the tree, `providedIn: 'root'` resolves to the host shell's root injector, whose `HttpClient` has none of the product's interceptors. angular-lab found it only with E2E: a confirmation timeout that worked in component tests (one `HttpClient`) silently disappeared in the federated app. Provide such services in the product's routes; a component test can reproduce the federation shape with a plain root `HttpClient` and the product's routes as a child.
- **Angular's own root services are not scoped by a child `provideHttpClient(...)`.** The lab's second case: the XSRF token extractor lives in `root`, so `withXsrfConfiguration(...)` in a product's routes still read the shell's cookie. Anything the product configures its own way — CSRF extraction, session, auth headers — goes in an interceptor or service the product provides in its routes, and is tested in the federation shape. Review which Angular services a child configuration really reaches; do not assume.
