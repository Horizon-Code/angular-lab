import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import type { HostManifest } from '@lab/shared-ui';
import { routes } from './app.routes';

/** The routes depend on the manifest read at start-up: which industries exist is configuration. */
export function appConfig(manifest: HostManifest): ApplicationConfig {
  return {
    providers: [provideBrowserGlobalErrorListeners(), provideRouter(routes(manifest), withComponentInputBinding())],
  };
}
