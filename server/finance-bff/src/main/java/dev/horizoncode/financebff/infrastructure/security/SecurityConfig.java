package dev.horizoncode.financebff.infrastructure.security;

import static dev.horizoncode.financebff.infrastructure.security.FinanceSecurity.AUTHORIZATION_BASE;
import static dev.horizoncode.financebff.infrastructure.security.FinanceSecurity.BASE;
import static dev.horizoncode.financebff.infrastructure.security.FinanceSecurity.CALLBACK_BASE;

import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.HttpSessionOAuth2AuthorizedClientRepository;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestCustomizers;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
import org.springframework.security.oauth2.core.oidc.IdTokenClaimNames;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRepository;

/**
 * The finance BFF's sign-in (plan, phase 5). The browser never holds a token:
 *
 * <ul>
 *   <li>OIDC authorization code flow with PKCE, as a confidential client; the tokens stay in the
 *       server-side session (PostgreSQL, Spring Session).
 *   <li>The browser gets {@code FINANCE_SESSION}: HttpOnly, Secure, SameSite=Lax, path
 *       {@code /api/finance}. Each industry has its own session; they never share a token.
 *   <li>Every change (POST, PUT, PATCH, DELETE) needs the CSRF token: cookie {@code FINANCE_XSRF},
 *       echoed in the {@code X-FINANCE-XSRF} header.
 *   <li>Every finance endpoint needs a signed-in user, except health, the contract and the
 *       session/login/logout endpoints. API calls get 401/403 Problem Details, never a redirect.
 *   <li>Ownership (a preview or an order is only visible to its owner) is enforced below, in the use
 *       cases: everything is scoped to the current client.
 * </ul>
 */
@Configuration
@EnableWebSecurity
@EnableConfigurationProperties({OidcProperties.class, SessionProperties.class})
class SecurityConfig {

  @Bean
  SecurityFilterChain financeApi(
      HttpSecurity http,
      ClientRegistrationRepository registrations,
      CsrfTokenRepository csrfTokens,
      SessionProperties session,
      Clock clock)
      throws Exception {
    DefaultOAuth2AuthorizationRequestResolver authorizationRequests =
        new DefaultOAuth2AuthorizationRequestResolver(registrations, AUTHORIZATION_BASE);
    // PKCE also for a confidential client: a stolen code is useless without the verifier.
    authorizationRequests.setAuthorizationRequestCustomizer(OAuth2AuthorizationRequestCustomizers.withPkce());

    http.securityMatcher(BASE + "/**")
        .authorizeHttpRequests(
            authorize ->
                authorize
                    .requestMatchers(HttpMethod.GET, BASE + "/health", BASE + "/openapi.json", BASE + "/session", BASE + "/login")
                    .permitAll()
                    .requestMatchers(HttpMethod.POST, BASE + "/logout")
                    .permitAll()
                    .requestMatchers(AUTHORIZATION_BASE + "/**", CALLBACK_BASE + "/**")
                    .permitAll()
                    .anyRequest()
                    .authenticated())
        .oauth2Login(
            login ->
                login
                    .authorizationEndpoint(endpoint -> endpoint.baseUri(AUTHORIZATION_BASE).authorizationRequestResolver(authorizationRequests))
                    .redirectionEndpoint(endpoint -> endpoint.baseUri(CALLBACK_BASE + "/*"))
                    // Tokens live in the session (so in PostgreSQL), not in one JVM's memory.
                    .authorizedClientRepository(new HttpSessionOAuth2AuthorizedClientRepository())
                    .successHandler(new LoginSuccessHandler(clock))
                    // Cancelled or failed sign-in: back to the public home, never into a redirect loop.
                    .failureHandler((request, response, exception) -> response.sendRedirect(ReturnTo.HOME)))
        .exceptionHandling(
            errors ->
                errors
                    .authenticationEntryPoint(
                        (request, response, exception) ->
                            JsonProblems.write(response, HttpServletResponse.SC_UNAUTHORIZED, JsonProblems.UNAUTHENTICATED))
                    .accessDeniedHandler(
                        (request, response, exception) ->
                            JsonProblems.write(response, HttpServletResponse.SC_FORBIDDEN, JsonProblems.FORBIDDEN)))
        .csrf(csrf -> csrf.csrfTokenRepository(csrfTokens).csrfTokenRequestHandler(new SpaCsrfTokenRequestHandler()))
        // Sign-out is an endpoint of the contract (SessionEndpoints), so it is documented and typed.
        .logout(AbstractHttpConfigurer::disable)
        // An API remembers no "request to replay after login": the page sends the user where it wants.
        .requestCache(AbstractHttpConfigurer::disable)
        .addFilterAfter(new SessionLifetimeFilter(clock, session.maxLifetime()), SecurityContextHolderFilter.class);
    return http.build();
  }

  @Bean
  CsrfTokenRepository financeCsrfTokens(@Value("${server.servlet.session.cookie.secure:true}") boolean secure) {
    CookieCsrfTokenRepository tokens = CookieCsrfTokenRepository.withHttpOnlyFalse();
    tokens.setCookieName(FinanceSecurity.CSRF_COOKIE);
    tokens.setHeaderName(FinanceSecurity.CSRF_HEADER);
    // Path "/": the page reads it from wherever it is (/finance/banking…), not only under /api/finance.
    tokens.setCookiePath("/");
    tokens.setCookieCustomizer(cookie -> cookie.secure(secure).sameSite("Strict"));
    return tokens;
  }

  @Bean
  ClientRegistrationRepository clientRegistrations(OidcProperties oidc) {
    ClientRegistration provider =
        ClientRegistration.withRegistrationId(FinanceSecurity.REGISTRATION_ID)
            .clientName("Lab identity provider")
            .clientId(oidc.clientId())
            .clientSecret(oidc.clientSecret())
            .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
            .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
            .redirectUri("{baseUrl}" + CALLBACK_BASE + "/{registrationId}")
            .scope("openid", "profile", "email")
            .issuerUri(oidc.issuer())
            .authorizationUri(oidc.authorizationUri())
            .tokenUri(oidc.tokenUri())
            .jwkSetUri(oidc.jwkSetUri())
            .userNameAttributeName(IdTokenClaimNames.SUB)
            .providerConfigurationMetadata(Map.of("end_session_endpoint", oidc.endSessionUri()))
            .build();
    return new InMemoryClientRegistrationRepository(provider);
  }
}
