package dev.horizoncode.financebff.support;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import dev.horizoncode.financebff.application.CurrentClientPort;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.MockMvcBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * A real PostgreSQL (same major version as docker-compose) for every integration test, plus a
 * clock tests can move and a current client tests can switch. Every MockMvc request is signed in
 * as ana with a valid CSRF token unless the test says otherwise (e.g. {@code .with(anonymous())});
 * the sign-in rules themselves are tested in SignInAndSessionTest.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

  @Bean
  @ServiceConnection
  PostgreSQLContainer postgres() {
    return new PostgreSQLContainer(DockerImageName.parse("postgres:18"));
  }

  @Bean
  @Primary
  MutableClock testClock() {
    return new MutableClock();
  }

  @Bean
  @Primary
  CurrentClientPort testClient(@Qualifier("sessionClient") CurrentClientPort session) {
    return new TestClient(session);
  }

  @Bean
  MockMvcBuilderCustomizer signedInByDefault() {
    return builder -> builder.defaultRequest(get("/").with(TestLogin.ana()).with(csrf()));
  }
}
