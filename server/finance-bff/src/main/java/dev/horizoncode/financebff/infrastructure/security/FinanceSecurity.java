package dev.horizoncode.financebff.infrastructure.security;

/** Names and paths of the finance industry's sign-in. Everything lives under the finance API prefix. */
final class FinanceSecurity {

  static final String BASE = "/api/finance";
  static final String REGISTRATION_ID = "lab-idp";
  /** Where the browser is sent to start the code flow (Spring builds the request: state, nonce, PKCE). */
  static final String AUTHORIZATION_BASE = BASE + "/oauth2/authorization";
  /** Where the identity provider sends the browser back with the code. */
  static final String CALLBACK_BASE = BASE + "/login/oauth2/code";

  /** Readable by the page (it copies it into the header); never sent to another industry's API. */
  static final String CSRF_COOKIE = "FINANCE_XSRF";
  static final String CSRF_HEADER = "X-FINANCE-XSRF";

  /** Session attributes. */
  static final String RETURN_TO = "finance.returnTo";
  static final String AUTHENTICATED_AT = "finance.authenticatedAt";

  private FinanceSecurity() {}
}
