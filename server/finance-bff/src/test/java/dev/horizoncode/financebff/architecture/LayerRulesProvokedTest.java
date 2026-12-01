package dev.horizoncode.financebff.architecture;

import static org.assertj.core.api.Assertions.assertThat;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.EvaluationResult;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * Provoked tests: each rule must FAIL against {@code fixtures.archviolation}, a tiny package that
 * breaks it on purpose. If someone loosens a rule until it stops catching anything, this fails.
 */
class LayerRulesProvokedTest {

  private static final String FIXTURE = "fixtures.archviolation";
  private static JavaClasses broken;

  @BeforeAll
  static void importFixture() {
    broken = new ClassFileImporter().importPackages(FIXTURE);
  }

  @Test
  void pure_domain_rule_catches_a_framework_import_in_the_domain() {
    EvaluationResult result = LayerRules.pureDomain(FIXTURE).evaluate(broken);

    assertThat(result.hasViolation()).isTrue();
    assertThat(result.getFailureReport().toString()).contains("SpringAwareRule");
  }

  @Test
  void layer_rule_catches_the_application_calling_infrastructure() {
    EvaluationResult result = LayerRules.layers(FIXTURE).evaluate(broken);

    assertThat(result.hasViolation()).isTrue();
    assertThat(result.getFailureReport().toString()).contains("LeakyUseCase");
  }

  @Test
  void layer_rule_catches_the_domain_calling_the_api() {
    EvaluationResult result = LayerRules.layers(FIXTURE).evaluate(broken);

    assertThat(result.hasViolation()).isTrue();
    assertThat(result.getFailureReport().toString()).contains("DomainThatKnowsHttp");
  }
}
