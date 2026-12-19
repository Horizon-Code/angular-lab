package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.PreviewPolicy;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.time.Clock;
import java.time.Instant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Use case: confirm a preview. Atomic and single-use (BR-2): the preview row is locked, so
 * concurrent confirmations run one after another; the first re-validates (BR-5) and either places
 * the order or rejects it, using the preview up either way; every later call gets 409 with that
 * outcome. A confirm-time rejection never creates an order.
 */
@Service
public class PlaceOrder {

  private final PreviewStorePort previews;
  private final SettleOrders settle;
  private final OrderChecks checks;
  private final CoreBankingGateway coreBank;
  private final CurrentClientPort currentClient;
  private final PreviewPolicy policy;
  private final Clock clock;

  public PlaceOrder(
      PreviewStorePort previews,
      SettleOrders settle,
      OrderChecks checks,
      CoreBankingGateway coreBank,
      CurrentClientPort currentClient,
      PreviewPolicy policy,
      Clock clock) {
    this.previews = previews;
    this.settle = settle;
    this.checks = checks;
    this.coreBank = coreBank;
    this.currentClient = currentClient;
    this.policy = policy;
    this.clock = clock;
  }

  public sealed interface Result permits Placed, Rejected {}

  public record Placed(String orderId, Status status) implements Result {}

  public record Rejected(RejectionReason reason) implements Result {}

  public enum Status {
    OPEN,
    EXECUTED
  }

  @Transactional
  public Result execute(String previewId, boolean consentAccepted) {
    String clientId = currentClient.clientId();
    Instant now = clock.instant();
    // Lock order, the same on every path that takes both: the client's open orders (settle), then the
    // preview-creation advisory lock, then the preview row. Settling here first, before locking the
    // preview, keeps a confirmation and a new review in another tab from deadlocking.
    settle.settle(clientId);
    PreviewStorePort.StoredPreview preview =
        PreviewAccess.usable(
            previews.lockForConfirmation(clientId, previewId).orElseThrow(() -> new PreviewNotFoundException(previewId)),
            now,
            policy.retention());

    // Missing consent is a malformed confirmation: the preview stays usable.
    if (preview.consentRequired() && !consentAccepted) {
      throw new ConsentRequiredException();
    }

    PreviewOrder.Command c = preview.command();
    Result result =
        switch (checks.run(clientId, c)) {
          case OrderChecks.Refused refused -> new Rejected(refused.reason());
          case OrderChecks.Passed passed -> {
            if (policy.priceMovedAgainstClient(
                c.side(), preview.estimatedTotal().amount(), passed.priced().estimatedTotal().amount())) {
              yield new Rejected(RejectionReason.PRICE_CHANGED);
            }
            yield switch (coreBank.place(
                previewId,
                new CoreBankingGateway.OrderRequest(clientId, c.symbol(), c.side(), c.type(), c.quantity(), c.price()))) {
              case CoreBankingGateway.NotPlaced notPlaced -> new Rejected(notPlaced.reason());
              case CoreBankingGateway.Placed placed ->
                  new Placed(previews.recordOrder(preview, placed.status(), passed.priced().estimatedTotal(), now), placed.status());
            };
          }
        };

    if (result instanceof Rejected rejected) {
      previews.markRejected(clientId, previewId, rejected.reason(), now);
    }
    return result;
  }
}
