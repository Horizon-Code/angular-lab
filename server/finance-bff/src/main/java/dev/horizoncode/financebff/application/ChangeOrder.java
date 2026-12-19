package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import dev.horizoncode.financebff.domain.order.BuyingPower;
import dev.horizoncode.financebff.domain.order.OrderAmendment;
import dev.horizoncode.financebff.domain.order.OrderDraft;
import dev.horizoncode.financebff.domain.order.OrderIssue;
import dev.horizoncode.financebff.domain.order.OrderPricing;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.OrderValidation;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Use cases: modify or cancel a placed order (domain rule 5). Both settle first (an order may have
 * executed since the client looked), lock the order, and refuse a change based on an old version
 * (409, with the order as it is now). The server re-validates a modification as it validates a new
 * order: tick, whole quantity, position for a sell, buying power for a buy (only the extra it would
 * reserve), and the bank's own checks.
 */
@Service
public class ChangeOrder {

  private static final Set<OrderIssue> PRICE_ISSUES =
      EnumSet.of(OrderIssue.PRICE_REQUIRED, OrderIssue.PRICE_NOT_POSITIVE, OrderIssue.PRICE_OFF_TICK);

  private final OrderBookPort orders;
  private final SettleOrders settle;
  private final ReferenceDataPort referenceData;
  private final CoreBankingGateway coreBank;
  private final CurrentClientPort currentClient;
  private final Clock clock;

  public ChangeOrder(
      OrderBookPort orders,
      SettleOrders settle,
      ReferenceDataPort referenceData,
      CoreBankingGateway coreBank,
      CurrentClientPort currentClient,
      Clock clock) {
    this.orders = orders;
    this.settle = settle;
    this.referenceData = referenceData;
    this.coreBank = coreBank;
    this.currentClient = currentClient;
    this.clock = clock;
  }

  /** New total quantity; new price (null keeps the current one); the version the client saw. */
  public record Amendment(BigDecimal quantity, BigDecimal price, int expectedVersion) {}

  public sealed interface Result permits Changed, Rejected {}

  public record Changed(OrderBookPort.StoredOrder order) implements Result {}

  public record Rejected(RejectionReason reason, OrderBookPort.StoredOrder order) implements Result {}

  @Transactional
  public Result modify(String orderId, Amendment amendment) {
    String clientId = currentClient.clientId();
    OrderBookPort.StoredOrder order = lockedAtVersion(clientId, orderId, amendment.expectedVersion());

    OrderAmendment.Problem problem =
        OrderAmendment.check(
            order.status(), order.type(), order.filledQuantity(), order.quantity(), order.price(), amendment.quantity(), amendment.price());
    if (problem != null) {
      throw new InvalidAmendmentException(problem);
    }
    BigDecimal newPrice = order.type() == OrderType.MARKET ? null : amendment.price() != null ? amendment.price() : order.price();
    BigDecimal newRemaining = amendment.quantity().subtract(order.filledQuantity());

    Instrument instrument =
        referenceData.instrument(clientId, order.symbol()).orElseThrow(() -> new UnknownInstrumentException(order.symbol()));
    // A sell may use what it already holds back for itself: available position + its own remaining quantity.
    BigDecimal sellable = instrument.held().add(order.side() == OrderSide.SELL ? order.remainingQuantity() : BigDecimal.ZERO);
    OrderDraft check = new OrderDraft(order.side(), order.type(), newRemaining, newPrice, instrument.tickSize(), sellable);
    List<OrderIssue> issues = OrderValidation.validate(check);
    if (issues.contains(OrderIssue.QUANTITY_NOT_POSITIVE) || issues.contains(OrderIssue.QUANTITY_NOT_WHOLE)) {
      throw new InvalidAmendmentException(issues);
    }
    if (issues.contains(OrderIssue.POSITION_EXCEEDED)) {
      return new Rejected(RejectionReason.POSITION_EXCEEDED, order);
    }
    if (issues.stream().anyMatch(PRICE_ISSUES::contains)) {
      return new Rejected(RejectionReason.INVALID_PRICE, order);
    }

    RateTable rates = referenceData.rates();
    Money accountCurrencyZero = Money.of(BigDecimal.ZERO, order.estimatedTotal().currency());
    OrderDraft whole = new OrderDraft(order.side(), order.type(), amendment.quantity(), newPrice, instrument.tickSize(), sellable);
    Money estimatedTotal = OrderPricing.price(instrument, whole, accountCurrencyZero.currency(), rates).estimatedTotal();

    if (order.side() == OrderSide.BUY) {
      BigDecimal before = OrderAmendment.remainingShare(order.estimatedTotal().amount(), order.quantity(), order.filledQuantity());
      BigDecimal after = OrderAmendment.remainingShare(estimatedTotal.amount(), amendment.quantity(), order.filledQuantity());
      BigDecimal extra = after.subtract(before);
      if (extra.signum() > 0) {
        CashAccount account =
            referenceData
                .cashAccount(clientId, order.cashAccountId())
                .orElseThrow(() -> new UnknownCashAccountException(order.cashAccountId()));
        if (BuyingPower.check(Money.of(extra, accountCurrencyZero.currency()), account.available(), rates) instanceof BuyingPower.Insufficient) {
          return new Rejected(RejectionReason.INSUFFICIENT_FUNDS, order);
        }
      }
    }

    if (coreBank.assess(
            new CoreBankingGateway.OrderRequest(clientId, order.symbol(), order.side(), order.type(), newRemaining, newPrice))
        instanceof CoreBankingGateway.Refused refused) {
      return new Rejected(refused.reason(), order);
    }

    Instant now = clock.instant();
    orders.amend(order, amendment.quantity(), newPrice, estimatedTotal, now);
    return new Changed(orders.find(clientId, orderId).orElseThrow());
  }

  /** Cancels what has not executed yet. What already executed stays executed. */
  @Transactional
  public OrderBookPort.StoredOrder cancel(String orderId, int expectedVersion) {
    String clientId = currentClient.clientId();
    OrderBookPort.StoredOrder order = lockedAtVersion(clientId, orderId, expectedVersion);
    orders.cancel(order, clock.instant());
    return orders.find(clientId, orderId).orElseThrow();
  }

  private OrderBookPort.StoredOrder lockedAtVersion(String clientId, String orderId, int expectedVersion) {
    settle.settle(clientId);
    OrderBookPort.StoredOrder order = orders.lock(clientId, orderId).orElseThrow(() -> new OrderNotFoundException(orderId));
    if (!order.status().canChange()) {
      throw new OrderNotChangeableException(order);
    }
    if (order.version() != expectedVersion) {
      throw new OrderChangedException(order);
    }
    return order;
  }
}
