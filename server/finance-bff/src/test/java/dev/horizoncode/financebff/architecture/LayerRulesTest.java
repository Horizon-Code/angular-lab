package dev.horizoncode.financebff.architecture;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class LayerRulesTest {

  private static final String ROOT = "dev.horizoncode.financebff";
  private static JavaClasses production;

  @BeforeAll
  static void importProductionCode() {
    production =
        new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages(ROOT);
  }

  @Test
  void layers_only_call_inwards() {
    LayerRules.layers(ROOT).check(production);
  }

  @Test
  void domain_is_pure_java() {
    LayerRules.pureDomain(ROOT).check(production);
  }
}
