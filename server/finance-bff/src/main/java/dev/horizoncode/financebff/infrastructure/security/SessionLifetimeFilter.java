package dev.horizoncode.financebff.infrastructure.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Ends a session that has lasted longer than {@code lab.session.max-lifetime} since sign-in, even if
 * the user has been active all along (the idle timeout alone would let it live forever), or a signed-in
 * session with no recorded sign-in time. The request
 * then continues as anonymous, so a protected call gets a 401.
 */
final class SessionLifetimeFilter extends OncePerRequestFilter {

  private final Clock clock;
  private final Duration maxLifetime;

  SessionLifetimeFilter(Clock clock, Duration maxLifetime) {
    this.clock = clock;
    this.maxLifetime = maxLifetime;
  }

  static Instant endsAt(Instant authenticatedAt, Duration maxLifetime) {
    return authenticatedAt.plus(maxLifetime);
  }

  /**
   * Past the limit, or signed in with no sign-in time at all: a future sign-in path that forgot to
   * record it must not get a session without an end.
   */
  private boolean expired(HttpSession session) {
    if (session.getAttribute(FinanceSecurity.AUTHENTICATED_AT) instanceof Instant signedIn) {
      return !clock.instant().isBefore(endsAt(signedIn, maxLifetime));
    }
    return SecurityContextHolder.getContext().getAuthentication() instanceof OAuth2AuthenticationToken;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    HttpSession session = request.getSession(false);
    if (session != null && expired(session)) {
      session.invalidate();
      SecurityContextHolder.clearContext();
    }
    chain.doFilter(request, response);
  }
}
