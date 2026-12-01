package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;

@Schema(name = "Money", description = "An amount in a currency. GBp (pence) is not GBP: 100 GBp = 1 GBP.")
public record MoneyDto(@Schema(requiredMode = REQUIRED) BigDecimal amount, @Schema(requiredMode = REQUIRED) Currency currency) {

  static MoneyDto from(Money money) {
    return new MoneyDto(money.amount(), money.currency());
  }
}
