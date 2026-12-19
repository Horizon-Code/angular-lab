package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import dev.horizoncode.financebff.application.OrderBookPort;
import dev.horizoncode.financebff.domain.money.Currency;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.Locale;

/** A placed order as its owner sees it in the order list and detail. */
@Schema(name = "Order")
@JsonInclude(JsonInclude.Include.NON_NULL)
public record OrderDto(
    @Schema(requiredMode = REQUIRED, description = "The order's reference, e.g. ORD-000042.") String orderId,
    @Schema(requiredMode = REQUIRED) String symbol,
    @Schema(requiredMode = REQUIRED) String instrumentName,
    @Schema(requiredMode = REQUIRED, description = "The instrument's trading currency: price and averageExecutedPrice are in it (GBp is not GBP).")
        Currency tradingCurrency,
    @Schema(requiredMode = REQUIRED) OrderDraftRequest.Side side,
    @Schema(requiredMode = REQUIRED) OrderDraftRequest.Type type,
    @Schema(requiredMode = REQUIRED, description = "Total quantity of the order.") BigDecimal quantity,
    @Schema(requiredMode = REQUIRED, description = "Quantity the bank has executed so far.") BigDecimal executedQuantity,
    @Schema(requiredMode = REQUIRED, description = "Quantity still to execute (0 once executed or cancelled).") BigDecimal remainingQuantity,
    @Schema(description = "Limit or stop price, in the trading currency. Absent at market.") BigDecimal price,
    @Schema(description = "Average price of what executed, in the trading currency. Absent until something executes.")
        BigDecimal averageExecutedPrice,
    @Schema(requiredMode = REQUIRED) Status status,
    @Schema(requiredMode = REQUIRED, description = "True while it can be modified or cancelled (open or partly executed).")
        boolean changeable,
    @Schema(requiredMode = REQUIRED, description = "Estimated total of the whole order, in the cash account's currency.")
        MoneyDto estimatedTotal,
    @Schema(requiredMode = REQUIRED, description = "Fees charged so far (once, at the first execution).") MoneyDto feesCharged,
    @Schema(
            requiredMode = REQUIRED,
            description = "Changes with every change to the order. Send it back to modify or cancel: a stale version gets 409.")
        int version,
    @Schema(requiredMode = REQUIRED) Instant createdAt,
    @Schema(requiredMode = REQUIRED) Instant updatedAt) {

  @Schema(name = "OrderLifecycleStatus")
  public enum Status {
    @JsonProperty("open")
    OPEN,
    @JsonProperty("partially-executed")
    PARTIALLY_EXECUTED,
    @JsonProperty("executed")
    EXECUTED,
    @JsonProperty("cancelled")
    CANCELLED
  }

  static OrderDto from(OrderBookPort.StoredOrder o) {
    boolean live = o.status().canChange();
    return new OrderDto(
        o.id(),
        o.symbol(),
        o.instrumentName(),
        o.tradingCurrency(),
        OrderDraftRequest.Side.valueOf(o.side().name().toLowerCase(Locale.ROOT)),
        OrderDraftRequest.Type.valueOf(o.type().name().toLowerCase(Locale.ROOT)),
        o.quantity(),
        o.filledQuantity(),
        live ? o.remainingQuantity() : BigDecimal.ZERO,
        o.price(),
        o.averageFillPrice(),
        Status.valueOf(o.status().name()),
        live,
        MoneyDto.from(o.estimatedTotal()),
        MoneyDto.from(o.feesCharged()),
        o.version(),
        o.createdAt(),
        o.updatedAt());
  }
}
