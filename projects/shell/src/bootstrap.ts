import { bootstrapApplication } from '@angular/platform-browser';
import type { NativeFederationResult } from '@angular-architects/native-federation';
import { FEDERATION, HOST_MANIFEST, parseHostManifest } from '@lab/shared-ui';
import { appConfig } from './app/app.config';
import { App } from './app/app';

export function bootstrap(federation: NativeFederationResult, rawManifest: unknown) {
  const { manifest, problems } = parseHostManifest(rawManifest);
  problems.forEach((p) => console.error(`federation.manifest.json: ${p}`));
  const config = appConfig(manifest);
  return bootstrapApplication(App, {
    ...config,
    providers: [...config.providers, { provide: FEDERATION, useValue: federation }, { provide: HOST_MANIFEST, useValue: manifest }],
  });
}
