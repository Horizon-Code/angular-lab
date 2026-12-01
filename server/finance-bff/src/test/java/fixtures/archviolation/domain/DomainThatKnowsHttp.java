package fixtures.archviolation.domain;

import fixtures.archviolation.api.SomeResponse;

/** Deliberate violation: the domain reaches out to the api layer. */
public class DomainThatKnowsHttp {

  public SomeResponse leak() {
    return new SomeResponse();
  }
}
