package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

@Schema(name = "PlaceOrderRequest")
public record PlaceOrderRequest(
    @Schema(requiredMode = REQUIRED) @NotBlank @Pattern(regexp = ApiPaths.PREVIEW_ID) String previewId,
    @Schema(requiredMode = REQUIRED, description = "True when the client accepted the document the preview asked for.")
        @NotNull
        Boolean consentAccepted) {}
