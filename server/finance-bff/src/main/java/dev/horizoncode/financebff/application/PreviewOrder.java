package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import dev.horizoncode.financebff.domain.order.BuyingPower;
import dev.horizoncode.financebff.domain.order.OrderDraft;
import dev.horizoncode.financebff.domain.order.OrderIssue;
import dev.horizoncode.financebff.domain.order.OrderPricing;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.OrderValidation;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.math.BigDecimal;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Use case: the bank validates and prices a draft before anything is placed. The server never
 * trusts what the frontend computed: it re-validates the draft, re-prices it and checks the cash.
 */
@Service
public class PreviewOrder {

  private static final Set<OrderIssue> PRICE_ISSUES =
      EnumSet.of(OrderIssue.PRICE_REQUIRED, OrderIssue.PRICE_NOT_POSITIVE, OrderIssue.PRICE_OFF_TICK);

  private final ReferenceDataPort referenceData;
  private final PreviewStorePort previews;
  private final CoreBankingGateway coreBank;
  private final CurrentClientPort currentClient;

  public PreviewOrder(
      ReferenceDataPort referenceData,
      PreviewStorePort previews,
      CoreBankingGateway coreBank,
      CurrentClientPort currentClient) {
    this.referenceData = referenceData;
    this.previews = previews;
    this.coreBank = coreBank;
    this.currentClient = currentClient;
  }

  public record Command(
      String symbol,
      OrderSide side,
      OrderType type,
      BigDecimal quantity,
      BigDecimal price,
      String cashAccountId) {}

  public sealed interface Result permits Ok, Rejected {}

  public record Ok(String previewId, Money estimatedTotal, Money fees, BigDecimal fxRate, boolean consentRequired)
      implements Result {}

  public record Rejected(RejectionReason reason) implements Result {}

  public Result execute(Command command) {
    String clientId = currentClient.clientId();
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
      return new Rejected(RejectionReason.POSITION_EXCEEDED);
    }
    if (issues.stream().anyMatch(PRICE_ISSUES::contains)) {
      return new Rejected(RejectionReason.INVALID_PRICE);
    }

    RateTable rates = referenceData.rates();
    OrderPricing.Priced priced = OrderPricing.price(instrument, draft, account.available().currency(), rates);

    if (command.side() == OrderSide.BUY
        && BuyingPower.check(priced.estimatedTotal(), account.available(), rates)
            instanceof BuyingPower.Insufficient) {
      return new Rejected(RejectionReason.INSUFFICIENT_FUNDS);
    }

    CoreBankingGateway.Assessment assessment =
        coreBank.assess(
            new CoreBankingGateway.OrderRequest(
                clientId, command.symbol(), command.side(), command.type(), command.quantity(), command.price()));
    return switch (assessment) {
      case CoreBankingGateway.Refused refused -> new Rejected(refused.reason());
      case CoreBankingGateway.Acceptable acceptable -> {
        PreviewStorePort.StoredPreview stored = previews.save(clientId, command);
        yield new Ok(
            stored.id(), priced.estimatedTotal(), priced.fees(), priced.fxRate(), acceptable.consentRequired());
      }
    };
  }
}
