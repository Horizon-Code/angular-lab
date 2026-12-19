package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import dev.horizoncode.financebff.domain.order.Fees;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderStatus;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Brings the client's orders up to date with what the core bank has executed, before anything reads
 * cash, positions or orders. The simulated bank reports executions when asked (no background job),
 * so every read sees the same state a running bank would have produced by now.
 *
 * <p>Accounting per execution, in the cash account's currency: a buy takes the executed value from
 * cash and adds to the position; a sell does the opposite. The fee is charged per
 * execution as it happens: the fee on everything executed so far (0.1 %, minimum 1.50, charged once)
 * minus what was already charged, so a cancelled remainder costs no fee (Rubén, 19 Dec 2026: "as
 * close to reality as possible"). An open buy keeps reserving the share of its estimate still to
 * execute, fee share included: cautious, it never lets the client overspend.
 */
@Service
public class SettleOrders {

  private final OrderBookPort orders;
  private final ReferenceDataPort referenceData;
  private final CoreBankingGateway coreBank;
  private final Clock clock;

  public SettleOrders(OrderBookPort orders, ReferenceDataPort referenceData, CoreBankingGateway coreBank, Clock clock) {
    this.orders = orders;
    this.referenceData = referenceData;
    this.coreBank = coreBank;
    this.clock = clock;
  }

  @Transactional
  public void settle(String clientId) {
    Instant now = clock.instant();
    RateTable rates = null;
    for (OrderBookPort.StoredOrder order : orders.lockUnsettled(clientId)) {
      Instrument instrument = referenceData.instrument(clientId, order.symbol()).orElse(null);
      if (instrument == null) {
        continue;
      }
      BigDecimal executed =
          coreBank
              .executedQuantity(
                  new CoreBankingGateway.Execution(order.id(), order.type(), order.side(), order.quantity(), order.price(), order.createdAt()),
                  instrument.price(),
                  now)
              .min(order.quantity());
      if (executed.compareTo(order.filledQuantity()) <= 0) {
        continue;
      }
      if (rates == null) {
        rates = referenceData.rates();
      }
      BigDecimal delta = executed.subtract(order.filledQuantity());
      Currency account = order.estimatedTotal().currency();
      Money value = rates.convert(Money.of(instrument.price().multiply(delta), instrument.currency()), account).round2();
      BigDecimal previous = order.averageFillPrice() == null ? BigDecimal.ZERO : order.averageFillPrice();
      BigDecimal average =
          previous.multiply(order.filledQuantity()).add(instrument.price().multiply(delta)).divide(executed, 6, RoundingMode.HALF_UP);
      // The fee follows what executed, as a broker charges it: the fee on everything executed so far
      // (0.1 %, minimum 1.50 once) minus what was already charged. A cancelled rest costs nothing.
      Money executedValue =
          rates.convert(Money.of(average.multiply(executed), instrument.currency()), account).round2();
      Money fee = Fees.orderFee(executedValue).minus(order.feesCharged()).round2();
      if (fee.isNegative()) {
        fee = Money.of(BigDecimal.ZERO, account);
      }
      Money cashDelta = order.side() == OrderSide.BUY ? negate(value.plus(fee)) : value.minus(fee);
      BigDecimal positionDelta = order.side() == OrderSide.BUY ? delta : delta.negate();
      OrderStatus status = executed.compareTo(order.quantity()) == 0 ? OrderStatus.EXECUTED : OrderStatus.PARTIALLY_EXECUTED;
      orders.recordExecution(order, executed, status, average, cashDelta.round2(), fee, positionDelta, now);
    }
  }

  private static Money negate(Money money) {
    return Money.of(money.amount().negate(), money.currency());
  }
}
