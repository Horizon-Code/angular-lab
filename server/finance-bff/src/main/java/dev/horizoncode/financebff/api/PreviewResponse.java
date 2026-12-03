package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.Instant;

/** Either the bank's stored preview or a business rejection. {@code outcome} tells them apart. */
@Schema(name = "PreviewResponse", oneOf = {PreviewResponse.Ok.class, RejectionDto.class})
public sealed interface PreviewResponse permits PreviewResponse.Ok, RejectionDto {

  /** {@code Preview} plus {@code outcome: ok}. */
  @Schema(name = "PreviewOk")
  @JsonInclude(JsonInclude.Include.NON_NULL)
  record Ok(
      @Schema(requiredMode = REQUIRED) OkOutcome outcome,
      @Schema(requiredMode = REQUIRED, description = "Opaque, single-use id of the stored preview.") String previewId,
      @Schema(requiredMode = REQUIRED) OrderDraftRequest draft,
      @Schema(requiredMode = REQUIRED) String instrumentName,
      @Schema(requiredMode = REQUIRED, description = "Order value in the cash account's currency.") MoneyDto estimatedValue,
      @Schema(requiredMode = REQUIRED) MoneyDto fees,
      @Schema(requiredMode = REQUIRED, description = "Estimated total in the cash account's currency, fees included.")
          MoneyDto estimatedTotal,
      @Schema(description = "1 unit of the trading currency's major currency (GBP for GBp) in the cash account's currency, 6 decimals. Absent when they match.")
          BigDecimal fxRate,
      @Schema(requiredMode = REQUIRED) boolean consentRequired,
      @Schema(requiredMode = REQUIRED) Instant createdAt,
      @Schema(requiredMode = REQUIRED, description = "After this instant the preview can no longer be confirmed.") Instant expiresAt)
      implements PreviewResponse {

    static Ok from(PreviewDto p) {
      return new Ok(
          OkOutcome.ok, p.previewId(), p.draft(), p.instrumentName(), p.estimatedValue(), p.fees(), p.estimatedTotal(),
          p.fxRate(), p.consentRequired(), p.createdAt(), p.expiresAt());
    }
  }

  /** Single-value enum: becomes the literal type {@code "ok"} in the generated TypeScript. */
  @Schema(name = "PreviewOkOutcome")
  enum OkOutcome {
    ok
  }
}
