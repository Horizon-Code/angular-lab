package dev.horizoncode.financebff.infrastructure.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.DefaultCookieSerializer;

/**
 * The finance industry's own session cookie. Set here, in code, because Spring Session does not read
 * the servlet container's cookie settings: without this bean the cookie was "SESSION; Path=/", sent
 * to every path of the origin and readable by name by any other industry (found by
 * SignInAndSessionTest, 19 Dec 2026).
 */
@Configuration
class SessionCookieConfig {

  static final String COOKIE = "FINANCE_SESSION";

  @Bean
  CookieSerializer financeSessionCookie(@Value("${server.servlet.session.cookie.secure:true}") boolean secure) {
    DefaultCookieSerializer cookie = new DefaultCookieSerializer();
    cookie.setCookieName(COOKIE);
    // Only sent to the finance API: never to the pages, never to another industry's API.
    cookie.setCookiePath(FinanceSecurity.BASE);
    cookie.setUseHttpOnlyCookie(true);
    cookie.setUseSecureCookie(secure);
    // Lax, not Strict: the identity provider's redirect back to the callback is a top-level GET.
    cookie.setSameSite("Lax");
    return cookie;
  }
}
