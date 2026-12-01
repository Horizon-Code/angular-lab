package dev.horizoncode.financebff.application;

/** Port: where the running version comes from. Implemented in the infrastructure layer. */
public interface BuildInfoPort {

  String version();
}
