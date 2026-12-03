package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import io.swagger.v3.oas.annotations.media.Schema;

@Schema(name = "CashAccount")
public record CashAccountDto(
    @Schema(requiredMode = REQUIRED) String id,
    @Schema(requiredMode = REQUIRED) String name,
    @Schema(requiredMode = REQUIRED, description = "Buying power: cash minus what open buy orders reserve. Always in a major currency.") MoneyDto available) {

  static CashAccountDto from(CashAccount a) {
    return new CashAccountDto(a.id(), a.name(), MoneyDto.from(a.available()));
  }
}
