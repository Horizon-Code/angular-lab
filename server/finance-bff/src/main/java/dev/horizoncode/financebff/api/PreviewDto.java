package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.horizoncode.financebff.application.PreviewStorePort;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.Instant;

/** A stored preview as the owner sees it (GET by id, pending check). */
@Schema(name = "Preview")
@JsonInclude(JsonInclude.Include.NON_NULL)
public record PreviewDto(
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
    @Schema(requiredMode = REQUIRED, description = "After this instant the preview can no longer be confirmed.") Instant expiresAt) {

  static PreviewDto from(PreviewStorePort.StoredPreview p, String instrumentName) {
    return new PreviewDto(
        p.id(),
        Drafts.toWire(p.command()),
        instrumentName,
        MoneyDto.from(p.estimatedValue()),
        MoneyDto.from(p.fees()),
        MoneyDto.from(p.estimatedTotal()),
        p.fxRate(),
        p.consentRequired(),
        p.createdAt(),
        p.expiresAt());
  }
}
