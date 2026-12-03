package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;

@Schema(name = "PlaceOrderResponse", oneOf = {PlaceOrderResponse.Accepted.class, RejectionDto.class})
public sealed interface PlaceOrderResponse permits PlaceOrderResponse.Accepted, RejectionDto {

  @Schema(name = "OrderAccepted")
  record Accepted(
      @Schema(requiredMode = REQUIRED) AcceptedOutcome outcome,
      @Schema(requiredMode = REQUIRED) String orderId,
      @Schema(requiredMode = REQUIRED) Status status)
      implements PlaceOrderResponse {}

  @Schema(name = "AcceptedOutcome")
  enum AcceptedOutcome {
    accepted
  }

  @Schema(name = "OrderStatus")
  public enum Status {
    open,
    executed
  }
}
