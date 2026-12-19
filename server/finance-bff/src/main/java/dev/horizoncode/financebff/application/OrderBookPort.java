package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderStatus;
import dev.horizoncode.financebff.domain.order.OrderType;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Port: the client's placed orders. Every read and write is scoped to the client; someone else's
 * order does not exist (404). Every write bumps {@code version}.
 */
public interface OrderBookPort {

  record StoredOrder(
      String id,
      String clientId,
      String cashAccountId,
      String symbol,
      String instrumentName,
      /** The instrument's trading currency: price and average price are in it (GBp is not GBP). */
      Currency tradingCurrency,
      OrderSide side,
      OrderType type,
      BigDecimal quantity,
      BigDecimal filledQuantity,
      BigDecimal price,
      BigDecimal averageFillPrice,
      OrderStatus status,
      /** Estimated total of the whole order at placement or last amendment, in the cash account's currency. */
      Money estimatedTotal,
      Money feesCharged,
      int version,
      Instant createdAt,
      Instant updatedAt) {

    public BigDecimal remainingQuantity() {
      return quantity.subtract(filledQuantity);
    }
  }

  /** Newest first. */
  List<StoredOrder> list(String clientId);

  Optional<StoredOrder> find(String clientId, String orderId);

  /** Locks the order (SELECT … FOR UPDATE) until the transaction ends. */
  Optional<StoredOrder> lock(String clientId, String orderId);

  /** Locks every order of the client the bank may still execute. */
  List<StoredOrder> lockUnsettled(String clientId);

  /**
   * The bank executed more of the order: new cumulative quantity, status and average price; the cash
   * account moves by {@code cashDelta} (negative for a buy) and the position by {@code positionDelta}.
   */
  void recordExecution(
      StoredOrder order,
      BigDecimal filledQuantity,
      OrderStatus status,
      BigDecimal averageFillPrice,
      Money cashDelta,
      Money feeCharged,
      BigDecimal positionDelta,
      Instant now);

  void amend(StoredOrder order, BigDecimal quantity, BigDecimal price, Money estimatedTotal, Instant now);

  void cancel(StoredOrder order, Instant now);
}
