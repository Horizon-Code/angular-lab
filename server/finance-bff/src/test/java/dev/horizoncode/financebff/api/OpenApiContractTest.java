package dev.horizoncode.financebff.api;

import static org.assertj.core.api.Assertions.fail;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * The committed contract ({@code contracts/finance/openapi.json}) must be exactly what the server
 * publishes. The frontend generates its types from that file, so this test closes the chain:
 * server code → OpenAPI → TypeScript.
 *
 * <p>After changing the API on purpose: {@code ./mvnw test -Dtest=OpenApiContractTest
 * -Dcontract.write=true}, then {@code npm run contract:generate}, and commit both files.
 */
@SpringBootTest
@AutoConfigureMockMvc
class OpenApiContractTest {

  static final Path CONTRACT = Path.of("../../contracts/finance/openapi.json");

  private static final JsonMapper MAPPER =
      JsonMapper.builder().enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).enable(SerializationFeature.INDENT_OUTPUT).build();

  @Autowired MockMvc mvc;

  @Test
  void committed_contract_matches_what_the_server_publishes() throws Exception {
    String published = mvc.perform(get("/api/finance/openapi.json")).andReturn().getResponse().getContentAsString();
    String canonical = canonical(published);

    if (Boolean.getBoolean("contract.write")) {
      Files.writeString(CONTRACT, canonical);
      return;
    }
    String committed = Files.exists(CONTRACT) ? Files.readString(CONTRACT) : "{}";
    if (!MAPPER.readTree(committed).equals(MAPPER.readTree(canonical))) {
      System.out.println("----- BEGIN PUBLISHED OPENAPI -----");
      System.out.println(canonical);
      System.out.println("----- END PUBLISHED OPENAPI -----");
      fail(
          "contracts/finance/openapi.json is out of date with the server. Run: ./mvnw test"
              + " -Dtest=OpenApiContractTest -Dcontract.write=true && npm run contract:generate");
    }
  }

  /** Keys sorted and indented, so the committed file has a stable, reviewable diff. */
  private static String canonical(String json) {
    JsonNode tree = MAPPER.readTree(json);
    Object plain = MAPPER.convertValue(tree, Object.class);
    return MAPPER.writeValueAsString(plain) + "\n";
  }
}
