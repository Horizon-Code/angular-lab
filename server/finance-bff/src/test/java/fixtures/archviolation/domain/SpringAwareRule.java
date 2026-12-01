package fixtures.archviolation.domain;

import org.springframework.stereotype.Component;

/** Deliberate violation: a domain class that depends on Spring. Never scanned by the app. */
@Component
public class SpringAwareRule {}
