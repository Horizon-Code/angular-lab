import { bootstrapApplication } from '@angular/platform-browser';
import type { NativeFederationResult } from '@angular-architects/native-federation';
import { FEDERATION, HOST_MANIFEST, type HostManifest } from '@lab/shared-ui';
import { appConfig } from './app/app.config';
import { App } from './app/app';

export function bootstrap(federation: NativeFederationResult, manifest: HostManifest) {
  const config = appConfig(manifest);
  return bootstrapApplication(App, {
    ...config,
    providers: [...config.providers, { provide: FEDERATION, useValue: federation }, { provide: HOST_MANIFEST, useValue: manifest }],
  });
}
