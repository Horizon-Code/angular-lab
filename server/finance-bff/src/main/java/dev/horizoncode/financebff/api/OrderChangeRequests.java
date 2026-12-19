package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import java.math.BigDecimal;

/** Bodies of the order changes. */
final class OrderChangeRequests {

  private OrderChangeRequests() {}

  @Schema(name = "OrderModification")
  record Modify(
      @Schema(requiredMode = REQUIRED, description = "New TOTAL quantity: what already executed plus what should still execute.")
          @NotNull
          @Digits(integer = 12, fraction = 6)
          @DecimalMax("1000000000")
          BigDecimal quantity,
      @Schema(description = "New limit or stop price. Omit to keep the current one; never at market; a partly executed order keeps its price.")
          @Digits(integer = 12, fraction = 6)
          BigDecimal price,
      @Schema(requiredMode = REQUIRED, description = "The order's version as last read.") @NotNull @PositiveOrZero Integer expectedVersion) {}

  @Schema(name = "OrderCancellation")
  record Cancel(
      @Schema(requiredMode = REQUIRED, description = "The order's version as last read.") @NotNull @PositiveOrZero Integer expectedVersion) {}
}
