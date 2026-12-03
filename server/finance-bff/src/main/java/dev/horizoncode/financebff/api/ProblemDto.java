package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;

/** Documentation-only: the shape of every error body (RFC 9457 Problem Details). */
@Schema(name = "Problem", description = "RFC 9457 Problem Details, served as application/problem+json.")
record ProblemDto(
    @Schema(
            requiredMode = REQUIRED,
            description = "/problems/invalid-draft · /problems/malformed-request · /problems/preview-not-found · /problems/preview-already-used · /problems/preview-expired · /problems/server-error")
        String type,
    @Schema(requiredMode = REQUIRED) String title,
    @Schema(requiredMode = REQUIRED) int status,
    String detail,
    String instance,
    @ArraySchema(
            arraySchema = @Schema(description = "Only for an invalid order draft or a missing consent: what is wrong."),
            schema = @Schema(implementation = IssueCode.class))
        List<IssueCode> issues,
    @Schema(description = "409 and 410 (owner only): the draft, so the ticket can be refilled.") OrderDraftRequest draft,
    @Schema(description = "409 when the preview placed an order.") String orderId,
    @Schema(description = "409 when the preview placed an order.") PlaceOrderResponse.Status orderStatus,
    @Schema(description = "409 when the preview was rejected at confirmation.") RejectionDto.Reason reason) {

  @Schema(name = "OrderIssue")
  enum IssueCode {
    @JsonProperty("quantity-not-positive")
    QUANTITY_NOT_POSITIVE,
    @JsonProperty("quantity-not-whole")
    QUANTITY_NOT_WHOLE,
    @JsonProperty("price-required")
    PRICE_REQUIRED,
    @JsonProperty("price-not-positive")
    PRICE_NOT_POSITIVE,
    @JsonProperty("price-off-tick")
    PRICE_OFF_TICK,
    @JsonProperty("position-exceeded")
    POSITION_EXCEEDED,
    @JsonProperty("consent-required")
    CONSENT_REQUIRED
  }
}
