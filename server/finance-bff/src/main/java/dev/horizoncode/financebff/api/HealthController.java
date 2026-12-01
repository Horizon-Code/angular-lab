package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.application.GetServiceStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public, unauthenticated "is it up and which version" endpoint for the frontend and for humans.
 * Kubernetes probes use the actuator endpoints on the management port instead.
 */
@RestController
@RequestMapping(path = ApiPaths.BASE, produces = MediaType.APPLICATION_JSON_VALUE)
class HealthController {

  private final GetServiceStatus getServiceStatus;

  HealthController(GetServiceStatus getServiceStatus) {
    this.getServiceStatus = getServiceStatus;
  }

  @GetMapping("/health")
  HealthResponse health() {
    return HealthResponse.from(getServiceStatus.execute());
  }
}
