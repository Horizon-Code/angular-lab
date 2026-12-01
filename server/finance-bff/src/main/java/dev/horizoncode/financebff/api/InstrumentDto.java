package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Currency;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;

@Schema(name = "Instrument")
public record InstrumentDto(
    @Schema(requiredMode = REQUIRED) String symbol,
    @Schema(requiredMode = REQUIRED) String name,
    @Schema(requiredMode = REQUIRED, description = "Last price in the trading currency.") BigDecimal price,
    @Schema(requiredMode = REQUIRED) Currency currency,
    @Schema(requiredMode = REQUIRED) BigDecimal tickSize,
    @Schema(requiredMode = REQUIRED, description = "Quantity the client holds and can sell (held minus open sell orders).")
        BigDecimal held) {

  static InstrumentDto from(Instrument i) {
    return new InstrumentDto(i.symbol(), i.name(), i.price(), i.currency(), i.tickSize(), i.held());
  }
}
