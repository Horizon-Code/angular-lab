package dev.horizoncode.financebff.infrastructure.security;

import dev.horizoncode.financebff.application.CurrentClientPort;
import dev.horizoncode.financebff.application.NoClientProfileException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.time.Instant;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * Adapter: the current client is the bank client linked to the signed-in identity (issuer + subject,
 * table {@code client_login}). Resolved once per request.
 */
@Component("sessionClient")
class SessionClient implements CurrentClientPort {

  private static final String RESOLVED = SessionClient.class.getName() + ".clientId";

  private final JdbcClient jdbc;
  private final SessionProperties session;

  SessionClient(JdbcClient jdbc, SessionProperties session) {
    this.jdbc = jdbc;
    this.session = session;
  }

  @Override
  public String clientId() {
    Optional<HttpServletRequest> request = currentRequest();
    if (request.isPresent() && request.get().getAttribute(RESOLVED) instanceof String resolved) {
      return resolved;
    }
    OidcUser user = signedInUser().orElseThrow(() -> new IllegalStateException("No signed-in user on a protected call"));
    String clientId =
        jdbc.sql("SELECT client_id FROM client_login WHERE issuer = :issuer AND subject = :subject")
            .param("issuer", user.getIdToken().getIssuer().toString())
            .param("subject", user.getSubject())
            .query(String.class)
            .optional()
            .orElseThrow(NoClientProfileException::new);
    request.ifPresent(r -> r.setAttribute(RESOLVED, clientId));
    return clientId;
  }

  @Override
  public Optional<Instant> sessionEndsAt() {
    return currentRequest().flatMap(SessionClient::signedInAt).map(at -> SessionLifetimeFilter.endsAt(at, session.maxLifetime()));
  }

  static Optional<OidcUser> signedInUser() {
    Authentication auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth instanceof OAuth2AuthenticationToken token && token.getPrincipal() instanceof OidcUser user) {
      return Optional.of(user);
    }
    return Optional.empty();
  }

  static Optional<Instant> signedInAt(HttpServletRequest request) {
    HttpSession s = request.getSession(false);
    return s != null && s.getAttribute(FinanceSecurity.AUTHENTICATED_AT) instanceof Instant at ? Optional.of(at) : Optional.empty();
  }

  private static Optional<HttpServletRequest> currentRequest() {
    return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes
        ? Optional.of(attributes.getRequest())
        : Optional.empty();
  }
}
