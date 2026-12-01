package dev.horizoncode.financebff.infrastructure;

import dev.horizoncode.financebff.application.BuildInfoPort;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.info.BuildProperties;
import org.springframework.stereotype.Component;

/**
 * Adapter: reads the version Maven wrote into {@code META-INF/build-info.properties}. When the
 * app runs without it (e.g. straight from an IDE), it reports {@code dev}.
 */
@Component
class SpringBuildInfoAdapter implements BuildInfoPort {

  private final String version;

  SpringBuildInfoAdapter(ObjectProvider<BuildProperties> buildProperties) {
    BuildProperties props = buildProperties.getIfAvailable();
    this.version = props != null && props.getVersion() != null ? props.getVersion() : "dev";
  }

  @Override
  public String version() {
    return version;
  }
}
