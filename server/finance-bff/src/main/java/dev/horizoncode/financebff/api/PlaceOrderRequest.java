package dev.horizoncode.financebff.api;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;

@Schema(name = "PlaceOrderRequest")
public record PlaceOrderRequest(@Schema(requiredMode = REQUIRED) @NotBlank String previewId) {}
