package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.PreviewPolicy;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Use case: the bank validates and prices a draft and stores it as a single-use preview with an
 * owner and an expiry. The preview replaces the client's pending one (BR-1, BR-4, BR-7).
 */
@Service
public class PreviewOrder {

  private final OrderChecks checks;
  private final PreviewStorePort previews;
  private final CoreBankingGateway coreBank;
  private final CurrentClientPort currentClient;
  private final PreviewPolicy policy;
  private final Clock clock;

  public PreviewOrder(
      OrderChecks checks,
      PreviewStorePort previews,
      CoreBankingGateway coreBank,
      CurrentClientPort currentClient,
      PreviewPolicy policy,
      Clock clock) {
    this.checks = checks;
    this.previews = previews;
    this.coreBank = coreBank;
    this.currentClient = currentClient;
    this.policy = policy;
    this.clock = clock;
  }

  public record Command(
      String symbol,
      OrderSide side,
      OrderType type,
      BigDecimal quantity,
      BigDecimal price,
      String cashAccountId) {}

  public sealed interface Result permits Ok, Rejected {}

  public record Ok(PreviewStorePort.StoredPreview preview, String instrumentName) implements Result {}

  public record Rejected(RejectionReason reason) implements Result {}

  @Transactional
  public Result execute(Command command) {
    String clientId = currentClient.clientId();
    return switch (checks.run(clientId, command)) {
      case OrderChecks.Refused refused -> new Rejected(refused.reason());
      case OrderChecks.Passed passed -> {
        Instant now = clock.instant();
        Instant byPolicy = policy.expiresAt(command.type(), now, coreBank.sessionClose(command.symbol(), now));
        // Never longer than the user's session: a preview must not be confirmable by a session that no longer exists.
        Instant expiresAt = currentClient.sessionEndsAt().filter(end -> end.isBefore(byPolicy)).orElse(byPolicy);
        PreviewStorePort.StoredPreview stored =
            previews.create(
                clientId,
                new PreviewStorePort.NewPreview(
                    command,
                    passed.priced().value(),
                    passed.priced().fees(),
                    passed.priced().estimatedTotal(),
                    passed.priced().fxRate(),
                    passed.consentRequired(),
                    now,
                    expiresAt));
        yield new Ok(stored, passed.instrument().name());
      }
    };
  }
}
