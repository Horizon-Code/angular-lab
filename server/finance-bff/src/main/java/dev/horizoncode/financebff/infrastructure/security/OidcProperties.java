package dev.horizoncode.financebff.infrastructure.security;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * The identity provider, endpoint by endpoint ({@code lab.oidc.*}). Not discovered at start-up: in
 * docker-compose the browser and the server reach the provider by different host names, so the
 * front-channel (authorization, end session) and back-channel (token, keys) URIs are set apart.
 * The issuer is still checked on every ID token.
 */
@ConfigurationProperties("lab.oidc")
record OidcProperties(
    String issuer,
    String authorizationUri,
    String tokenUri,
    String jwkSetUri,
    String endSessionUri,
    String clientId,
    String clientSecret) {}
