package dev.horizoncode.financebff.domain;

import java.util.Objects;

/**
 * What the service says about itself. Pure Java: the domain layer knows nothing about Spring,
 * HTTP or persistence (checked by {@code LayerRulesTest}).
 */
public record ServiceStatus(String service, String version, State state) {

  public enum State {
    UP
  }

  public ServiceStatus {
    Objects.requireNonNull(service, "service");
    Objects.requireNonNull(version, "version");
    Objects.requireNonNull(state, "state");
    if (service.isBlank()) {
      throw new IllegalArgumentException("service must not be blank");
    }
  }

  public static ServiceStatus up(String service, String version) {
    return new ServiceStatus(service, version, State.UP);
  }
}
