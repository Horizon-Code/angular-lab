package dev.horizoncode.financebff.application;

import java.time.Instant;
import java.util.Optional;

/**
 * Port: who the current client is — the bank client linked to the signed-in user of the session.
 * Every read and write is scoped to this id.
 */
public interface CurrentClientPort {

  /** @throws NoClientProfileException when the signed-in user has no bank client linked to them. */
  String clientId();

  /** The latest instant the current session can last. A preview never outlives it (plan, phase 5). */
  default Optional<Instant> sessionEndsAt() {
    return Optional.empty();
  }
}
