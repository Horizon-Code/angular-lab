package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;

@Schema(name = "OrderDraftRequest")
public record OrderDraftRequest(
    @Schema(requiredMode = REQUIRED) @NotBlank String symbol,
    @Schema(requiredMode = REQUIRED) @NotNull Side side,
    @Schema(requiredMode = REQUIRED) @NotNull Type type,
    @Schema(requiredMode = REQUIRED) @NotNull BigDecimal quantity,
    @Schema(description = "Required for limit and stop orders, in the instrument's quote currency.") BigDecimal price,
    @Schema(requiredMode = REQUIRED) @NotBlank String cashAccountId) {

  /** Wire values are lowercase, as the frontend sends them. */
  @Schema(name = "OrderSide")
  public enum Side {
    buy,
    sell
  }

  @Schema(name = "OrderType")
  public enum Type {
    market,
    limit,
    stop
  }
}
