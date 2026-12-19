package dev.horizoncode.financebff.infrastructure.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;

/** A session never outlives lab.session.max-lifetime, however active the user is. */
class SessionLifetimeFilterTest {

  private static final Instant SIGNED_IN = Instant.parse("2026-12-19T08:00:00Z");
  private static final Duration MAX = Duration.ofHours(8);

  @AfterEach
  void clear() {
    SecurityContextHolder.clearContext();
  }

  private MockHttpSession run(Instant now) throws Exception {
    MockHttpSession session = new MockHttpSession();
    session.setAttribute(FinanceSecurity.AUTHENTICATED_AT, SIGNED_IN);
    MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/finance/instruments");
    request.setSession(session);
    SecurityContextHolder.getContext().setAuthentication(new TestingAuthenticationToken("ana", "n/a", "ROLE_USER"));
    new SessionLifetimeFilter(Clock.fixed(now, ZoneOffset.UTC), MAX).doFilter(request, new MockHttpServletResponse(), new MockFilterChain());
    return session;
  }

  @Test
  void keepsAYoungSession() throws Exception {
    MockHttpSession session = run(SIGNED_IN.plus(MAX).minusSeconds(1));
    assertThat(session.isInvalid()).isFalse();
    assertThat(SecurityContextHolder.getContext().getAuthentication()).isNotNull();
  }

  @Test
  void endsASessionAtItsMaximumLifetime() throws Exception {
    MockHttpSession session = run(SIGNED_IN.plus(MAX));
    assertThat(session.isInvalid()).isTrue();
    assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
  }

  @Test
  void endsASignedInSessionThatHasNoSignInTime() throws Exception {
    MockHttpSession session = new MockHttpSession();
    MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/finance/instruments");
    request.setSession(session);
    OidcIdToken idToken = OidcIdToken.withTokenValue("t").subject("ana").issuedAt(SIGNED_IN).expiresAt(SIGNED_IN.plusSeconds(60)).build();
    DefaultOidcUser user = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), idToken);
    SecurityContextHolder.getContext().setAuthentication(new OAuth2AuthenticationToken(user, user.getAuthorities(), "lab-idp"));
    new SessionLifetimeFilter(Clock.fixed(SIGNED_IN, ZoneOffset.UTC), MAX).doFilter(request, new MockHttpServletResponse(), new MockFilterChain());
    assertThat(session.isInvalid()).isTrue();
    assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
  }
}
