package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.ServiceStatus;
import org.springframework.stereotype.Service;

/** Use case: report that the service is up and which version is running. */
@Service
public class GetServiceStatus {

  static final String SERVICE_NAME = "finance-bff";

  private final BuildInfoPort buildInfo;

  public GetServiceStatus(BuildInfoPort buildInfo) {
    this.buildInfo = buildInfo;
  }

  public ServiceStatus execute() {
    return ServiceStatus.up(SERVICE_NAME, buildInfo.version());
  }
}
