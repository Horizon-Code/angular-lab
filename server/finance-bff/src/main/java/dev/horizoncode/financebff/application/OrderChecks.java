package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.RateTable;
import dev.horizoncode.financebff.domain.order.BuyingPower;
import dev.horizoncode.financebff.domain.order.OrderDraft;
import dev.horizoncode.financebff.domain.order.OrderIssue;
import dev.horizoncode.financebff.domain.order.OrderPricing;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderValidation;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * The checks the bank runs on a draft, used twice: when the preview is created and again right
 * before placing (re-validation, BR-5). The server never trusts what the frontend computed.
 */
@Component
public class OrderChecks {

  private static final Set<OrderIssue> PRICE_ISSUES =
      EnumSet.of(OrderIssue.PRICE_REQUIRED, OrderIssue.PRICE_NOT_POSITIVE, OrderIssue.PRICE_OFF_TICK);

  private final ReferenceDataPort referenceData;
  private final CoreBankingGateway coreBank;
  private final SettleOrders settle;

  public OrderChecks(ReferenceDataPort referenceData, CoreBankingGateway coreBank, SettleOrders settle) {
    this.referenceData = referenceData;
    this.coreBank = coreBank;
    this.settle = settle;
  }

  public sealed interface Outcome permits Passed, Refused {}

  public record Passed(Instrument instrument, CashAccount account, OrderPricing.Priced priced, boolean consentRequired)
      implements Outcome {}

  public record Refused(RejectionReason reason) implements Outcome {}

  /**
   * @throws UnknownInstrumentException, UnknownCashAccountException, InvalidOrderException for a
   *     malformed draft (400)
   */
  public Outcome run(String clientId, PreviewOrder.Command command) {
    // Cash and positions as they are now: the bank may have executed orders since the last read.
    settle.settle(clientId);
    Instrument instrument =
        referenceData
            .instrument(clientId, command.symbol())
            .orElseThrow(() -> new UnknownInstrumentException(command.symbol()));
    CashAccount account =
        referenceData
            .cashAccount(clientId, command.cashAccountId())
            .orElseThrow(() -> new UnknownCashAccountException(command.cashAccountId()));

    OrderDraft draft =
        new OrderDraft(
            command.side(), command.type(), command.quantity(), command.price(), instrument.tickSize(), instrument.held());
    List<OrderIssue> issues = OrderValidation.validate(draft);
    if (issues.contains(OrderIssue.QUANTITY_NOT_POSITIVE) || issues.contains(OrderIssue.QUANTITY_NOT_WHOLE)) {
      throw new InvalidOrderException(issues);
    }
    if (issues.contains(OrderIssue.POSITION_EXCEEDED)) {
      return new Refused(RejectionReason.POSITION_EXCEEDED);
    }
    if (issues.stream().anyMatch(PRICE_ISSUES::contains)) {
      return new Refused(RejectionReason.INVALID_PRICE);
    }

    RateTable rates = referenceData.rates();
    OrderPricing.Priced priced = OrderPricing.price(instrument, draft, account.available().currency(), rates);

    // `available` is already the buying power: cash minus what open buys reserve (BR-9).
    if (command.side() == OrderSide.BUY
        && BuyingPower.check(priced.estimatedTotal(), account.available(), rates) instanceof BuyingPower.Insufficient) {
      return new Refused(RejectionReason.INSUFFICIENT_FUNDS);
    }

    return switch (coreBank.assess(
        new CoreBankingGateway.OrderRequest(
            clientId, command.symbol(), command.side(), command.type(), command.quantity(), command.price()))) {
      case CoreBankingGateway.Refused refused -> new Refused(refused.reason());
      case CoreBankingGateway.Acceptable acceptable -> new Passed(instrument, account, priced, acceptable.consentRequired());
    };
  }
}
