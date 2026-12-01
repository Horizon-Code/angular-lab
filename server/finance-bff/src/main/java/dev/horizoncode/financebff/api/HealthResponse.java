package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import dev.horizoncode.financebff.domain.ServiceStatus;
import io.swagger.v3.oas.annotations.media.Schema;

/** Wire format of {@code GET /api/finance/health}. Kept apart from the domain record on purpose. */
public record HealthResponse(
    @Schema(requiredMode = REQUIRED) String status,
    @Schema(requiredMode = REQUIRED) String service,
    @Schema(requiredMode = REQUIRED) String version) {

  static HealthResponse from(ServiceStatus status) {
    return new HealthResponse(status.state().name(), status.service(), status.version());
  }
}
