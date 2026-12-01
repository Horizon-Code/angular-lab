package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;

/** Either the bank's priced preview or a business rejection. {@code outcome} tells them apart. */
@Schema(name = "PreviewResponse", oneOf = {PreviewResponse.Ok.class, RejectionDto.class})
public sealed interface PreviewResponse permits PreviewResponse.Ok, RejectionDto {

  @Schema(name = "PreviewOk")
  @JsonInclude(JsonInclude.Include.NON_NULL)
  record Ok(
      @Schema(requiredMode = REQUIRED) OkOutcome outcome,
      @Schema(requiredMode = REQUIRED, description = "Opaque, single-use id of the stored preview.") String previewId,
      @Schema(requiredMode = REQUIRED, description = "Estimated total in the cash account's currency, fees included.")
          MoneyDto estimatedTotal,
      @Schema(requiredMode = REQUIRED) MoneyDto fees,
      @Schema(description = "1 unit of the trading currency in the cash account's currency, when they differ.")
          BigDecimal fxRate,
      @Schema(requiredMode = REQUIRED) boolean consentRequired)
      implements PreviewResponse {}

  /** Single-value enum: becomes the literal type {@code "ok"} in the generated TypeScript. */
  @Schema(name = "PreviewOkOutcome")
  enum OkOutcome {
    ok
  }
}
