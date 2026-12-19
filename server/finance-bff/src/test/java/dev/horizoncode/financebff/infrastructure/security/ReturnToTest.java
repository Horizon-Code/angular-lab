package dev.horizoncode.financebff.infrastructure.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

/** After sign-in the user only ever lands on a path of this same origin (no open redirect). */
class ReturnToTest {

  @ParameterizedTest
  @ValueSource(strings = {"/", "/finance", "/finance/banking", "/finance/banking/review/pv_abc-123?scenario=slow", "/finance#top"})
  void keepsPathsOnThisOrigin(String path) {
    assertThat(ReturnTo.safe(path)).isEqualTo(path);
  }

  @ParameterizedTest
  @NullAndEmptySource
  @ValueSource(
      strings = {
        "https://evil.example/", "//evil.example/x", "/\\evil.example", "\\\\evil.example", "evil.example",
        "javascript:alert(1)", "/finance\r\nSet-Cookie: x=1", "/a b", "/api/finance/logout", "/api/finance/login?returnTo=/x"
      })
  void sendsAnythingElseHome(String requested) {
    assertThat(ReturnTo.safe(requested)).isEqualTo("/");
  }

  @org.junit.jupiter.api.Test
  void refusesAbsurdlyLongTargets() {
    assertThat(ReturnTo.safe("/" + "a".repeat(3000))).isEqualTo("/");
  }
}
