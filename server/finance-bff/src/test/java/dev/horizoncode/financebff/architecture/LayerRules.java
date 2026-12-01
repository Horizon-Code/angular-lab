package dev.horizoncode.financebff.architecture;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.library.Architectures.layeredArchitecture;

import com.tngtech.archunit.lang.ArchRule;
import java.util.List;

/**
 * The layer rules of finance-bff, written once and parameterised by root package so the same
 * rules run against the real code ({@link LayerRulesTest}) and against a deliberately broken
 * fixture ({@link LayerRulesProvokedTest}). A rule that never fails proves nothing.
 *
 * <pre>
 *   api ─────────► application ─────► domain
 *   infrastructure ─► application ──► domain
 * </pre>
 */
final class LayerRules {

  private LayerRules() {}

  /** Who may call whom. Nobody calls api or infrastructure; they are the edges. */
  static ArchRule layers(String root) {
    return layeredArchitecture()
        .consideringOnlyDependenciesInLayers()
        .layer("Api").definedBy(root + ".api..")
        .layer("Application").definedBy(root + ".application..")
        .layer("Domain").definedBy(root + ".domain..")
        .layer("Infrastructure").definedBy(root + ".infrastructure..")
        .whereLayer("Api").mayNotBeAccessedByAnyLayer()
        .whereLayer("Infrastructure").mayNotBeAccessedByAnyLayer()
        .whereLayer("Application").mayOnlyBeAccessedByLayers("Api", "Infrastructure")
        .whereLayer("Domain").mayOnlyBeAccessedByLayers("Application", "Api", "Infrastructure")
        .because("the domain is the centre; adapters (api, infrastructure) sit at the edges");
  }

  /**
   * The domain is pure Java: only the JDK and itself. Same rule as the frontend's pure domain,
   * so business rules can be read, tested and reasoned about without a framework.
   */
  static ArchRule pureDomain(String root) {
    return classes()
        .that().resideInAPackage(root + ".domain..")
        .should().onlyDependOnClassesThat()
        .resideInAnyPackage(root + ".domain..", "java..")
        .because("the domain holds business rules only; no Spring, Jakarta, HTTP or persistence");
  }

  static List<ArchRule> all(String root) {
    return List.of(layers(root), pureDomain(root));
  }
}
