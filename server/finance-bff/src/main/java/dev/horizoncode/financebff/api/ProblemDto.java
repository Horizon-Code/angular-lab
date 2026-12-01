package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;

/** Documentation-only: the shape of every error body (RFC 9457 Problem Details). */
@Schema(name = "Problem", description = "RFC 9457 Problem Details, served as application/problem+json.")
record ProblemDto(
    @Schema(requiredMode = REQUIRED) String type,
    @Schema(requiredMode = REQUIRED) String title,
    @Schema(requiredMode = REQUIRED) int status,
    String detail,
    String instance,
    @ArraySchema(
            arraySchema = @Schema(description = "Only for an invalid order draft: what is wrong with it."),
            schema = @Schema(implementation = IssueCode.class))
        List<IssueCode> issues) {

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
    POSITION_EXCEEDED
  }
}
