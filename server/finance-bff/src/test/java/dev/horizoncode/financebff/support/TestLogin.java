package dev.horizoncode.financebff.support;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;

import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * Signed-in users for MockMvc, as the identity provider would describe them: issuer and subject of
 * the demo users of infra/keycloak/lab-realm.json (linked to bank clients by V4).
 */
public final class TestLogin {

  /** lab.oidc.issuer's default. */
  public static final String ISSUER = "http://localhost:8180/realms/lab";
  public static final String ANA = "6a1f3c52-8d1e-4b7a-9c3d-0a5e2f4b1a01";
  public static final String BEN = "6a1f3c52-8d1e-4b7a-9c3d-0a5e2f4b1a02";

  private TestLogin() {}

  public static RequestPostProcessor ana() {
    return as(ANA, "ana", "Ana Demo");
  }

  public static RequestPostProcessor ben() {
    return as(BEN, "ben", "Ben Demo");
  }

  public static RequestPostProcessor as(String subject, String username, String name) {
    return oidcLogin()
        .idToken(token -> token.issuer(ISSUER).subject(subject).claim("preferred_username", username).claim("name", name));
  }
}
