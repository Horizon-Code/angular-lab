package dev.horizoncode.financebff.infrastructure.faults;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;

/**
 * Reads {@code X-Lab-Scenario} on finance API calls and applies the HTTP-level faults (500s,
 * slowness, a confirmation that never answers…). Business-level faults are applied by the
 * decorators in this package. Exists only with the {@code faults} profile: never active by
 * default, never in production.
 */
@Component
@Profile("faults")
class FaultInjectionFilter extends OncePerRequestFilter {

  private static final Logger log = LoggerFactory.getLogger(FaultInjectionFilter.class);
  private static final String PREVIEWS = "/api/finance/orders/previews";
  private static final String PENDING = PREVIEWS + "/pending";
  private static final String ORDERS = "/api/finance/orders";
  private static final Pattern PREVIEW_ID = Pattern.compile("\"previewId\"\\s*:\\s*\"([^\"]+)\"");
  private static final Pattern ORDER_ID_IN_BODY = Pattern.compile("\"orderId\"\\s*:\\s*\"([^\"]+)\"");
  private static final Pattern ORDER_BY_ID = Pattern.compile("^/api/finance/orders/(?!previews(?:/|$))([^/]+)$");
  private static final Pattern CANCELLATION = Pattern.compile("^/api/finance/orders/(?!previews/)([^/]+)/cancellation$");
  private static final String INVALID_AMENDMENT =
      "{\"type\":\"/problems/invalid-amendment\",\"title\":\"Bad Request\",\"status\":400,"
          + "\"detail\":\"This change leaves the order as it is.\"}";
  private static final String PROBLEM_500 =
      "{\"type\":\"/problems/server-error\",\"title\":\"Internal Server Error\",\"status\":500,"
          + "\"detail\":\"Something went wrong on our side. Try again in a moment.\"}";

  private final HeldOrders held;
  /** "scenario:orderId" pairs whose first change already behaved badly: later ones behave normally. */
  private final Set<String> firstChangeDone = ConcurrentHashMap.newKeySet();
  private final Duration slowDelay;
  private final Duration noResponseDelay;
  /** "scenario:previewId" pairs whose first confirmation already failed: later ones behave normally. */
  private final Set<String> firstConfirmationDone = ConcurrentHashMap.newKeySet();

  FaultInjectionFilter(
      HeldOrders held,
      @Value("${lab.faults.slow-delay:1500ms}") Duration slowDelay,
      @Value("${lab.faults.no-response-delay:30s}") Duration noResponseDelay) {
    this.held = held;
    this.slowDelay = slowDelay;
    this.noResponseDelay = noResponseDelay;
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
    String method = request.getMethod();
    String path = request.getRequestURI();
    boolean isPreviewById = path.startsWith(PREVIEWS + "/") && !path.equals(PENDING);

    switch (scenario) {
      case SERVER_ERROR -> fail(response, 500);
      case SLOW -> {
        sleep(slowDelay);
        chain.doFilter(request, response);
      }
      case PENDING_CHECK_ERROR -> failIf("GET".equals(method) && path.equals(PENDING), request, response, chain);
      case PREVIEW_LOAD_ERROR -> failIf("GET".equals(method) && isPreviewById, request, response, chain);
      case DISCARD_ERROR -> failIf("DELETE".equals(method) && isPreviewById, request, response, chain);
      case PLACE_SERVER_ERROR, PLACE_ERROR_AFTER_PLACING, PLACE_NO_RESPONSE -> {
        if (!("POST".equals(method) && path.equals(ORDERS))) {
          chain.doFilter(request, response);
          return;
        }
        BufferedBodyRequest buffered = new BufferedBodyRequest(request);
        Matcher m = PREVIEW_ID.matcher(buffered.body());
        boolean first = m.find() && firstConfirmationDone.add(scenario.code() + ":" + m.group(1));
        if (!first) {
          chain.doFilter(buffered, response);
          return;
        }
        switch (scenario) {
          case PLACE_SERVER_ERROR -> fail(response, 500);
          case PLACE_NO_RESPONSE -> {
            sleep(noResponseDelay);
            fail(response, 504);
          }
          default -> {
            // Place the order for real, then lose the answer.
            ContentCachingResponseWrapper swallowed = new ContentCachingResponseWrapper(response);
            chain.doFilter(buffered, swallowed);
            fail(response, 500);
          }
        }
      }
      case ORDERS_EMPTY -> {
        if ("GET".equals(method) && path.equals(ORDERS)) {
          response.setStatus(200);
          response.setContentType("application/json");
          response.getOutputStream().write("[]".getBytes(StandardCharsets.UTF_8));
        } else {
          chain.doFilter(request, response);
        }
      }
      case PLACE_HELD -> {
        if (!("POST".equals(method) && path.equals(ORDERS))) {
          chain.doFilter(request, response);
          return;
        }
        // Place for real, read the order id from the answer, remember it, pass the answer on.
        ContentCachingResponseWrapper answer = new ContentCachingResponseWrapper(response);
        chain.doFilter(request, answer);
        Matcher m = ORDER_ID_IN_BODY.matcher(new String(answer.getContentAsByteArray(), StandardCharsets.UTF_8));
        if (answer.getStatus() == 200 && m.find()) {
          held.hold(m.group(1));
        }
        answer.copyBodyToResponse();
      }
      case AMENDMENT_INVALID -> {
        if ("PATCH".equals(method) && ORDER_BY_ID.matcher(path).matches()) {
          response.setStatus(400);
          response.setContentType("application/problem+json");
          response.getOutputStream().write(INVALID_AMENDMENT.getBytes(StandardCharsets.UTF_8));
        } else {
          chain.doFilter(request, response);
        }
      }
      case CHANGE_NO_RESPONSE, CANCEL_ERROR_AFTER_CANCELLING -> {
        Matcher byId = ORDER_BY_ID.matcher(path);
        Matcher cancellation = CANCELLATION.matcher(path);
        boolean isModify = "PATCH".equals(method) && byId.matches();
        boolean isCancel = "POST".equals(method) && cancellation.matches();
        boolean applies = scenario == FaultScenario.CHANGE_NO_RESPONSE ? isModify || isCancel : isCancel;
        String orderId = isModify ? byId.group(1) : isCancel ? cancellation.group(1) : null;
        if (!applies || !firstChangeDone.add(scenario.code() + ":" + orderId)) {
          chain.doFilter(request, response);
          return;
        }
        if (scenario == FaultScenario.CHANGE_NO_RESPONSE) {
          sleep(noResponseDelay);
          fail(response, 504);
        } else {
          // Cancel for real, then lose the answer.
          ContentCachingResponseWrapper swallowed = new ContentCachingResponseWrapper(response);
          chain.doFilter(request, swallowed);
          fail(response, 500);
        }
      }
      default -> chain.doFilter(request, response);
    }
  }

  private void failIf(boolean condition, HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    if (condition) {
      fail(response, 500);
    } else {
      chain.doFilter(request, response);
    }
  }

  private static void fail(HttpServletResponse response, int status) throws IOException {
    if (!response.isCommitted()) {
      response.resetBuffer();
    }
    response.setStatus(status);
    response.setContentType("application/problem+json");
    // Output stream, not writer: after a swallowed response the stream may already be in use.
    response.getOutputStream().write(PROBLEM_500.replace("500", String.valueOf(status)).getBytes(StandardCharsets.UTF_8));
  }

  private static void sleep(Duration delay) {
    try {
      Thread.sleep(delay);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }

  /** Reads the body once so the filter can look at the preview id and the controller can still read it. */
  private static final class BufferedBodyRequest extends HttpServletRequestWrapper {

    private final byte[] body;

    BufferedBodyRequest(HttpServletRequest request) throws IOException {
      super(request);
      this.body = request.getInputStream().readAllBytes();
    }

    String body() {
      return new String(body, StandardCharsets.UTF_8);
    }

    @Override
    public ServletInputStream getInputStream() {
      ByteArrayInputStream in = new ByteArrayInputStream(body);
      return new ServletInputStream() {
        @Override
        public boolean isFinished() {
          return in.available() == 0;
        }

        @Override
        public boolean isReady() {
          return true;
        }

        @Override
        public void setReadListener(ReadListener listener) {
          throw new UnsupportedOperationException();
        }

        @Override
        public int read() {
          return in.read();
        }
      };
    }

    @Override
    public BufferedReader getReader() {
      return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8));
    }
  }
}
