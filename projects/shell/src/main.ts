import { initFederation } from '@angular-architects/native-federation';
import { federationMap, fetchHostManifest } from '@lab/shared-ui';

// Level 1 is the only app that initialises federation when the tree runs together. Its manifest
// says which industries exist, where they are deployed and the route and menu entry of each:
// federation gets the plain name → entry map, the app gets the rest (routes and menu).
fetchHostManifest('federation.manifest.json')
  .then((manifest) =>
    initFederation(federationMap(manifest), { hostRemoteEntry: { url: './remoteEntry.json' } }).then((federation) =>
      import('./bootstrap').then((m) => m.bootstrap(federation, manifest)),
    ),
  )
  .catch((err) => console.error(err));
