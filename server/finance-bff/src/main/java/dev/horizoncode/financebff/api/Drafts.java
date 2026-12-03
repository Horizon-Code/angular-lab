package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import java.util.Locale;

/** Wire draft ↔ use-case command. */
final class Drafts {

  private Drafts() {}

  static PreviewOrder.Command toCommand(OrderDraftRequest r) {
    return new PreviewOrder.Command(
        r.symbol(),
        OrderSide.valueOf(r.side().name().toUpperCase(Locale.ROOT)),
        OrderType.valueOf(r.type().name().toUpperCase(Locale.ROOT)),
        r.quantity(),
        r.price(),
        r.cashAccountId());
  }

  static OrderDraftRequest toWire(PreviewOrder.Command c) {
    return new OrderDraftRequest(
        c.symbol(),
        OrderDraftRequest.Side.valueOf(c.side().name().toLowerCase(Locale.ROOT)),
        OrderDraftRequest.Type.valueOf(c.type().name().toLowerCase(Locale.ROOT)),
        c.quantity(),
        c.price(),
        c.cashAccountId());
  }
}
