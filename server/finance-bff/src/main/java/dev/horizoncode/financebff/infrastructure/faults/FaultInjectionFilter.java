package dev.horizoncode.financebff.infrastructure.faults;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Reads {@code X-Lab-Scenario} on finance API calls and applies the HTTP-level faults (500,
 * slowness). Business-level faults are applied by the decorators in this package. Exists only with
 * the {@code faults} profile: never active by default, never in production.
 */
@Component
@Profile("faults")
class FaultInjectionFilter extends OncePerRequestFilter {

  private static final Logger log = LoggerFactory.getLogger(FaultInjectionFilter.class);

  private final Duration slowDelay;

  FaultInjectionFilter(@Value("${lab.faults.slow-delay:1500ms}") Duration slowDelay) {
    this.slowDelay = slowDelay;
    log.warn("Fault injection is ON (profile 'faults'): the {} header changes how the API answers.", FaultScenario.HEADER);
  }

  @Override
  protected boolean shouldNotFilter(HttpServletRequest request) {
    String path = request.getRequestURI();
    return !path.startsWith("/api/finance/") || path.equals("/api/finance/health") || path.equals("/api/finance/openapi.json");
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    FaultScenario scenario = FaultScenario.parse(request.getHeader(FaultScenario.HEADER));
    request.setAttribute(FaultScenario.ATTRIBUTE, scenario);

    switch (scenario) {
      case SERVER_ERROR -> {
        response.setStatus(500);
        response.setContentType("application/problem+json");
        response.getWriter()
            .write(
                "{\"type\":\"about:blank\",\"title\":\"Internal Server Error\",\"status\":500,"
                    + "\"detail\":\"Something went wrong on our side. Try again in a moment.\"}");
      }
      case SLOW -> {
        sleep();
        chain.doFilter(request, response);
      }
      default -> chain.doFilter(request, response);
    }
  }

  private void sleep() {
    try {
      Thread.sleep(slowDelay);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }
}
