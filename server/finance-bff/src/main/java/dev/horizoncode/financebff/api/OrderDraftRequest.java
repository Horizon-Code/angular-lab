package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;

/**
 * {@code @Digits} bounds every number: a 12-character {@code 1e999999999} would otherwise reach
 * {@code BigDecimal.setScale} and try to build a billion-digit number.
 */
@Schema(name = "OrderDraftRequest")
public record OrderDraftRequest(
    @Schema(requiredMode = REQUIRED) @NotBlank String symbol,
    @Schema(requiredMode = REQUIRED) @NotNull Side side,
    @Schema(requiredMode = REQUIRED) @NotNull Type type,
    @Schema(requiredMode = REQUIRED) @NotNull @Digits(integer = 9, fraction = 6) BigDecimal quantity,
    @Schema(description = "Required for limit and stop orders, in the instrument's quote currency.")
        @Digits(integer = 12, fraction = 6)
        BigDecimal price,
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
