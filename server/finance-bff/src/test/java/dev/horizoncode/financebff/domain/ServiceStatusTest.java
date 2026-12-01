package dev.horizoncode.financebff.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class ServiceStatusTest {

  @Test
  void up_reports_the_service_and_version() {
    ServiceStatus status = ServiceStatus.up("finance-bff", "1.2.3");

    assertThat(status.state()).isEqualTo(ServiceStatus.State.UP);
    assertThat(status.version()).isEqualTo("1.2.3");
  }

  @Test
  void a_blank_service_name_is_rejected() {
    assertThatThrownBy(() -> ServiceStatus.up(" ", "1.0.0"))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
