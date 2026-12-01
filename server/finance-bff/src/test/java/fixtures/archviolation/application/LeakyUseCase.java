package fixtures.archviolation.application;

import fixtures.archviolation.infrastructure.SomeRepository;

/** Deliberate violation: a use case that uses an adapter directly instead of a port. */
public class LeakyUseCase {

  public String run() {
    return new SomeRepository().find();
  }
}
