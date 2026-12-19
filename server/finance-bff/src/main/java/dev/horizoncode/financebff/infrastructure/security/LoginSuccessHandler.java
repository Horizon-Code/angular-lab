package dev.horizoncode.financebff.infrastructure.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.time.Clock;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;

/**
 * After the code flow: remember when the user signed in (the session's absolute limit counts from
 * here) and send them back to the page they wanted, already validated by {@link ReturnTo}.
 */
final class LoginSuccessHandler implements AuthenticationSuccessHandler {

  private final Clock clock;

  LoginSuccessHandler(Clock clock) {
    this.clock = clock;
  }

  @Override
  public void onAuthenticationSuccess(HttpServletRequest request, HttpServletResponse response, Authentication authentication)
      throws IOException {
    HttpSession session = request.getSession();
    session.setAttribute(FinanceSecurity.AUTHENTICATED_AT, clock.instant());
    Object returnTo = session.getAttribute(FinanceSecurity.RETURN_TO);
    session.removeAttribute(FinanceSecurity.RETURN_TO);
    response.sendRedirect(returnTo instanceof String path ? ReturnTo.safe(path) : ReturnTo.HOME);
  }
}
