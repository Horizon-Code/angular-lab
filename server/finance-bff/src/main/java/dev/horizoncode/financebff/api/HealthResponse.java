package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.domain.ServiceStatus;

/** Wire format of {@code GET /api/finance/health}. Kept apart from the domain record on purpose. */
public record HealthResponse(String status, String service, String version) {

  static HealthResponse from(ServiceStatus status) {
    return new HealthResponse(status.state().name(), status.service(), status.version());
  }
}
