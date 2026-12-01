package dev.horizoncode.financebff.api;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.servers.Server;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Metadata of the published contract. Kept stable on purpose (no build version, no host) so the
 * committed contract only changes when the API changes.
 */
@Configuration
class OpenApiConfig {

  static final String CONTRACT_VERSION = "1";

  @Bean
  OpenAPI financeOpenApi() {
    return new OpenAPI()
        .info(
            new Info()
                .title("finance-bff API")
                .version(CONTRACT_VERSION)
                .description("Contract of /api/finance. Source of truth for the TypeScript types in libs/finance/data-access."))
        .servers(List.of(new Server().url("/")));
  }
}
