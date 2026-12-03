package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;

@Schema(name = "Rejection", description = "A business rejection: not an error, an outcome with a reason.")
public record RejectionDto(
    @Schema(requiredMode = REQUIRED) RejectedOutcome outcome, @Schema(requiredMode = REQUIRED) Reason reason)
    implements PreviewResponse, PlaceOrderResponse {

  static RejectionDto of(Reason reason) {
    return new RejectionDto(RejectedOutcome.rejected, reason);
  }

  @Schema(name = "RejectedOutcome")
  public enum RejectedOutcome {
    rejected
  }

  @Schema(name = "RejectionReason")
  public enum Reason {
    @com.fasterxml.jackson.annotation.JsonProperty("insufficient-funds")
    INSUFFICIENT_FUNDS,
    @com.fasterxml.jackson.annotation.JsonProperty("market-closed")
    MARKET_CLOSED,
    @com.fasterxml.jackson.annotation.JsonProperty("invalid-price")
    INVALID_PRICE,
    @com.fasterxml.jackson.annotation.JsonProperty("position-exceeded")
    POSITION_EXCEEDED,
    @com.fasterxml.jackson.annotation.JsonProperty("price-changed")
    PRICE_CHANGED
  }
}
