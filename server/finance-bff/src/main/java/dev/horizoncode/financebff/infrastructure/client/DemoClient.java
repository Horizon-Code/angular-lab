package dev.horizoncode.financebff.infrastructure.client;

import dev.horizoncode.financebff.application.CurrentClientPort;
import org.springframework.stereotype.Component;

/** Until authentication lands (phase 5): everyone is the demo client. */
@Component
class DemoClient implements CurrentClientPort {

  static final String DEMO_CLIENT_ID = "demo-client";

  @Override
  public String clientId() {
    return DEMO_CLIENT_ID;
  }
}
