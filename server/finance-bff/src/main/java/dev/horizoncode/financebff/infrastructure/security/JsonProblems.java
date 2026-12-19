package dev.horizoncode.financebff.infrastructure.security;

import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * The security layer's answers as RFC 9457 Problem Details, like every other error of the API. An
 * API call never gets a redirect to a login page: the page decides how to sign the user in.
 */
final class JsonProblems {

  static final String UNAUTHENTICATED =
      "{\"type\":\"/problems/unauthenticated\",\"title\":\"Unauthorized\",\"status\":401,"
          + "\"detail\":\"Sign in to continue.\"}";
  static final String FORBIDDEN =
      "{\"type\":\"/problems/forbidden\",\"title\":\"Forbidden\",\"status\":403,"
          + "\"detail\":\"This request was refused. Reload the page and try again.\"}";

  private JsonProblems() {}

  static void write(HttpServletResponse response, int status, String body) throws IOException {
    response.setStatus(status);
    response.setContentType("application/problem+json");
    response.setCharacterEncoding(StandardCharsets.UTF_8.name());
    response.getWriter().write(body);
  }
}
