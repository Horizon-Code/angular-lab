package dev.horizoncode.financebff.infrastructure.security;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** {@code lab.session.*}: the absolute limit of a session, however active the user is. */
@ConfigurationProperties("lab.session")
record SessionProperties(Duration maxLifetime) {

  SessionProperties {
    if (maxLifetime == null) {
      maxLifetime = Duration.ofHours(8);
    }
    if (maxLifetime.isNegative() || maxLifetime.isZero()) {
      throw new IllegalArgumentException("lab.session.max-lifetime must be positive");
    }
  }
}
