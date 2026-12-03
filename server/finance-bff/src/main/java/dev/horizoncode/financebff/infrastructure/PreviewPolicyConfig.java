package dev.horizoncode.financebff.infrastructure;

import dev.horizoncode.financebff.domain.order.PreviewPolicy;
import java.math.BigDecimal;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Binds {@code lab.previews.*}; an invalid value (e.g. a 6-minute market expiry) stops start-up. */
@Configuration
@EnableConfigurationProperties(PreviewPolicyConfig.Properties.class)
class PreviewPolicyConfig {

  @ConfigurationProperties("lab.previews")
  record Properties(Duration marketTtl, Duration limitTtl, BigDecimal priceTolerance, Duration retention) {}

  @Bean
  PreviewPolicy previewPolicy(Properties p) {
    return new PreviewPolicy(
        p.marketTtl() == null ? Duration.ofMinutes(3) : p.marketTtl(),
        p.limitTtl(),
        p.priceTolerance() == null ? new BigDecimal("0.001") : p.priceTolerance(),
        p.retention() == null ? Duration.ofHours(24) : p.retention());
  }
}
