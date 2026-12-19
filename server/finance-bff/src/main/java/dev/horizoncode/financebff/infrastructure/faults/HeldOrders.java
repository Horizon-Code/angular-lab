package dev.horizoncode.financebff.infrastructure.faults;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Orders placed with the {@code place-held} scenario: the simulated bank never executes them, so a
 * test has time to open a market order's modify form. Remembered for the server's lifetime.
 */
@Component
@Profile("faults")
class HeldOrders {

  private final Set<String> orderIds = ConcurrentHashMap.newKeySet();

  void hold(String orderId) {
    orderIds.add(orderId);
  }

  boolean isHeld(String orderId) {
    return orderIds.contains(orderId);
  }
}
