import { HttpClient, HttpXsrfTokenExtractor, withXsrfConfiguration } from '@angular/common/http';
import { DestroyRef, DOCUMENT, inject, Injectable, InjectionToken, Provider, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** The finance industry's API. Its session cookie (FINANCE_SESSION) is HttpOnly and only sent here. */
export const FINANCE_SESSION_API = '/api/finance';

const FINANCE_XSRF_COOKIE = 'FINANCE_XSRF';

/**
 * Finance's CSRF token: the server sets the FINANCE_XSRF cookie; Angular copies it into the
 * X-FINANCE-XSRF header of every change to a relative URL. Each industry has its own names, so
 * one industry's token never travels to another's API.
 */
export const financeXsrf = withXsrfConfiguration({ cookieName: FINANCE_XSRF_COOKIE, headerName: 'X-FINANCE-XSRF' });

/**
 * Reads finance's CSRF cookie. Needed next to `financeXsrf` in every HttpClient provided below the
 * root: Angular's token extractor is a ROOT service, so it reads the ROOT injector's cookie name
 * ("XSRF-TOKEN") and ignores a cookie name configured in a child injector. Without this, the header
 * name is finance's but the token is missing, and every change is refused with 403 (found by the
 * E2E suite, 19 Dec 2026).
 */
@Injectable()
class FinanceXsrfTokenExtractor extends HttpXsrfTokenExtractor {
  private readonly document = inject(DOCUMENT);

  override getToken(): string | null {
    const prefix = `${FINANCE_XSRF_COOKIE}=`;
    const cookie = (this.document.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(prefix));
    return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null;
  }
}

/** Provide next to an HttpClient that uses `financeXsrf`. */
export function provideFinanceXsrfToken(): Provider {
  return { provide: HttpXsrfTokenExtractor, useClass: FinanceXsrfTokenExtractor };
}

export interface FinanceUser {
  readonly name: string;
  readonly username: string;
}

export type FinanceSessionState =
  | { readonly status: 'unknown' }
  | { readonly status: 'signed-in'; readonly user: FinanceUser; readonly expiresAt: string | null }
  /** `elsewhere`: the user signed out in another tab of this browser. */
  | { readonly status: 'signed-out'; readonly elsewhere: boolean }
  /** The session check itself failed (server down, network): the pages show their own errors. */
  | { readonly status: 'unavailable' };

/** The server's answers (contract: FinanceSession and SignOut in contracts/finance/openapi.json). */
interface SessionWire {
  readonly authenticated: boolean;
  readonly user?: FinanceUser;
  readonly expiresAt?: string;
}
interface SignOutWire {
  readonly logoutUrl?: string;
}

/** Where the browser goes to sign in to finance and come back to `returnTo` (a path on this origin). */
export function financeSignInUrl(returnTo: string): string {
  return `${FINANCE_SESSION_API}/login?returnTo=${encodeURIComponent(returnTo)}`;
}

/**
 * A full-page navigation (sign-in and sign-out leave the app). Tests replace it. Root-provided on
 * purpose: it holds no state and no session, it only wraps `location.assign`.
 */
export const FINANCE_NAVIGATE = new InjectionToken<(url: string) => void>('FINANCE_NAVIGATE', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return (url: string) => document.location.assign(url);
  },
});

const CHANNEL = 'lab-finance-session';
const SIGNED_OUT = 'signed-out';

/**
 * The finance session as the pages see it. Deliberately NOT `providedIn: 'root'`: under the
 * federated host the root injector is the root shell's, shared by every industry. The industry
 * shell (finance-shell) provides it in its routes; finance-banking provides its own only when it
 * runs standalone. The root shell never sees it (Sheriff: "an area's security → only that area").
 */
@Injectable()
export class FinanceSession {
  private readonly http = inject(HttpClient);
  private readonly navigate = inject(FINANCE_NAVIGATE);
  private readonly current = signal<FinanceSessionState>({ status: 'unknown' });
  private loading: Promise<FinanceSessionState> | null = null;
  private readonly channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);

  readonly state = this.current.asReadonly();
  /** Set when signing out failed: the session may still be open on the server. */
  readonly signOutFailed = signal(false);

  constructor() {
    this.channel?.addEventListener('message', (event: MessageEvent) => {
      if (event.data === SIGNED_OUT) {
        this.loading = null;
        this.current.set({ status: 'signed-out', elsewhere: true });
      }
    });
    inject(DestroyRef).onDestroy(() => this.channel?.close());
  }

  /** Asks the server once who is signed in (again after a sign-out in another tab, or after a failure). */
  load(): Promise<FinanceSessionState> {
    this.loading ??= firstValueFrom(this.http.get<SessionWire>(`${FINANCE_SESSION_API}/session`)).then(
      (wire) => this.settle(wire.authenticated && wire.user ? { status: 'signed-in', user: wire.user, expiresAt: wire.expiresAt ?? null } : { status: 'signed-out', elsewhere: false }),
      () => {
        this.loading = null;
        return this.settle({ status: 'unavailable' });
      },
    );
    return this.loading;
  }

  signIn(returnTo: string): void {
    this.navigate(financeSignInUrl(returnTo));
  }

  /**
   * Ends the finance session on the server, tells the other tabs, then lets the identity provider
   * end its own session and send the browser to the public home.
   */
  async signOut(): Promise<void> {
    this.signOutFailed.set(false);
    let wire: SignOutWire;
    try {
      wire = await firstValueFrom(this.http.post<SignOutWire>(`${FINANCE_SESSION_API}/logout`, null));
    } catch {
      this.signOutFailed.set(true);
      return;
    }
    this.loading = null;
    this.current.set({ status: 'signed-out', elsewhere: false });
    this.channel?.postMessage(SIGNED_OUT);
    this.navigate(wire.logoutUrl ?? '/');
  }

  private settle(state: FinanceSessionState): FinanceSessionState {
    this.current.set(state);
    return state;
  }
}
