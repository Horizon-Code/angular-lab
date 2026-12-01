package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.RejectionReason;
import org.springframework.stereotype.Service;

/**
 * Use case: place the order of a validated preview. Confirming the same preview twice never
 * creates two orders: the preview id is the idempotency key towards the core bank and a unique
 * constraint in storage. (Phase 4 makes the preview single-use, re-validates price, cash and position before placing,
 * and reserves cash for open buys — today only open sells reduce what can be sold.)
 */
@Service
public class PlaceOrder {

  private final PreviewStorePort previews;
  private final CoreBankingGateway coreBank;
  private final CurrentClientPort currentClient;

  public PlaceOrder(PreviewStorePort previews, CoreBankingGateway coreBank, CurrentClientPort currentClient) {
    this.previews = previews;
    this.coreBank = coreBank;
    this.currentClient = currentClient;
  }

  public sealed interface Result permits Placed, Rejected {}

  public record Placed(String orderId, Status status) implements Result {}

  public record Rejected(RejectionReason reason) implements Result {}

  public enum Status {
    OPEN,
    EXECUTED
  }

  public Result execute(String previewId) {
    String clientId = currentClient.clientId();
    PreviewStorePort.StoredPreview preview =
        previews.find(clientId, previewId).orElseThrow(() -> new PreviewNotFoundException(previewId));
    PreviewOrder.Command c = preview.command();

    CoreBankingGateway.Placement placement =
        coreBank.place(
            previewId,
            new CoreBankingGateway.OrderRequest(clientId, c.symbol(), c.side(), c.type(), c.quantity(), c.price()));
    return switch (placement) {
      case CoreBankingGateway.NotPlaced notPlaced -> new Rejected(notPlaced.reason());
      case CoreBankingGateway.Placed placed -> {
        PreviewStorePort.PlacedOrder order = previews.recordOnce(preview, placed.status());
        yield new Placed(order.orderId(), order.status());
      }
    };
  }
}
