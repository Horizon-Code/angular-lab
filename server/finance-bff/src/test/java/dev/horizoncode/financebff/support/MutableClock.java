package dev.horizoncode.financebff.support;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;

/** A clock tests can move forward instead of sleeping. Follows real time until {@link #fixAt}. */
public class MutableClock extends Clock {

  private final AtomicReference<Instant> fixed = new AtomicReference<>();

  @Override
  public ZoneId getZone() {
    return ZoneOffset.UTC;
  }

  @Override
  public Clock withZone(ZoneId zone) {
    return this;
  }

  @Override
  public Instant instant() {
    Instant f = fixed.get();
    return f != null ? f : Instant.now();
  }

  public void fixAt(Instant instant) {
    fixed.set(instant);
  }

  public void advance(Duration duration) {
    fixed.updateAndGet(f -> (f != null ? f : Instant.now()).plus(duration));
  }

  public void reset() {
    fixed.set(null);
  }
}
