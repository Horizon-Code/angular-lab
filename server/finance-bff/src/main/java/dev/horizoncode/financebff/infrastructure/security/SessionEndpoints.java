package dev.horizoncode.financebff.infrastructure.security;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.csrf.CsrfLogoutHandler;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * The finance session as the pages see it: who is signed in, how to sign in, how to sign out. The
 * industry shell (finance-shell) calls these; the root shell knows nothing about them.
 */
@RestController
@RequestMapping(path = FinanceSecurity.BASE)
class SessionEndpoints {

  private final OidcProperties oidc;
  private final SessionProperties session;
  private final CsrfLogoutHandler csrfLogout;

  SessionEndpoints(OidcProperties oidc, SessionProperties session, CsrfTokenRepository csrfTokens) {
    this.oidc = oidc;
    this.session = session;
    this.csrfLogout = new CsrfLogoutHandler(csrfTokens);
  }

  @Schema(name = "FinanceSession")
  @JsonInclude(JsonInclude.Include.NON_NULL)
  record SessionResponse(
      @Schema(requiredMode = REQUIRED) boolean authenticated,
      @Schema(description = "Present when authenticated.") SessionUser user,
      @Schema(description = "When the session ends at the latest, however active the user is. Present when authenticated.")
          Instant expiresAt) {}

  @Schema(name = "SessionUser")
  record SessionUser(
      @Schema(requiredMode = REQUIRED, description = "Display name.") String name,
      @Schema(requiredMode = REQUIRED) String username) {}

  @Schema(name = "SignOut")
  @JsonInclude(JsonInclude.Include.NON_NULL)
  record SignOutResponse(
      @Schema(description = "Where to send the browser to end the session at the identity provider too. Absent if there was no session.")
          String logoutUrl) {}

  @GetMapping(path = "/session", produces = MediaType.APPLICATION_JSON_VALUE)
  @Operation(summary = "Who is signed in to finance. Always 200; never creates a session.")
  SessionResponse session(HttpServletRequest request) {
    return SessionClient.signedInUser()
        .map(
            user ->
                new SessionResponse(
                    true,
                    new SessionUser(displayName(user), username(user)),
                    SessionClient.signedInAt(request).map(at -> SessionLifetimeFilter.endsAt(at, session.maxLifetime())).orElse(null)))
        .orElseGet(() -> new SessionResponse(false, null, null));
  }

  /**
   * Starts sign-in: remembers where to come back (a path on this origin only) and sends the browser
   * to the identity provider. A full-page navigation, not an API call.
   */
  @GetMapping("/login")
  @Operation(summary = "Start sign-in (browser navigation). Redirects to the identity provider, then back to returnTo.")
  @ApiResponse(responseCode = "302", description = "To the identity provider, or straight to returnTo if already signed in.")
  ResponseEntity<Void> login(@RequestParam(required = false) String returnTo, HttpServletRequest request) {
    String target = ReturnTo.safe(returnTo);
    if (SessionClient.signedInUser().isPresent()) {
      return redirect(target);
    }
    request.getSession().setAttribute(FinanceSecurity.RETURN_TO, target);
    return redirect(FinanceSecurity.AUTHORIZATION_BASE + "/" + FinanceSecurity.REGISTRATION_ID);
  }

  /**
   * Ends the finance session here (session and CSRF token gone) and tells the page where to send the
   * browser so the identity provider ends its session too. Needs the CSRF token: nobody can sign a
   * user out from another site.
   */
  @PostMapping(path = "/logout", produces = MediaType.APPLICATION_JSON_VALUE)
  @Operation(summary = "Sign out of finance.")
  SignOutResponse logout(HttpServletRequest request, HttpServletResponse response) {
    Authentication auth = SecurityContextHolder.getContext().getAuthentication();
    String logoutUrl = SessionClient.signedInUser().map(user -> providerLogoutUrl(user, request)).orElse(null);
    new SecurityContextLogoutHandler().logout(request, response, auth);
    csrfLogout.logout(request, response, auth);
    return new SignOutResponse(logoutUrl);
  }

  private String providerLogoutUrl(OidcUser user, HttpServletRequest request) {
    String home = ServletUriComponentsBuilder.fromContextPath(request).replacePath(ReturnTo.HOME).replaceQuery(null).toUriString();
    return UriComponentsBuilder.fromUriString(oidc.endSessionUri())
        .queryParam("client_id", oidc.clientId())
        .queryParam("id_token_hint", user.getIdToken().getTokenValue())
        .queryParam("post_logout_redirect_uri", home)
        .encode()
        .build()
        .toUriString();
  }

  private static String displayName(OidcUser user) {
    if (user.getFullName() != null && !user.getFullName().isBlank()) {
      return user.getFullName();
    }
    return username(user);
  }

  private static String username(OidcUser user) {
    return user.getPreferredUsername() != null ? user.getPreferredUsername() : user.getSubject();
  }

  private static ResponseEntity<Void> redirect(String location) {
    return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(location)).build();
  }
}
