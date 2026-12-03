package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.application.ManagePreviews;
import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.application.ReadReferenceData;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The /api/finance contract. Thin: translates HTTP to use cases and back, nothing else. */
@RestController
@Validated
@RequestMapping(path = ApiPaths.BASE, produces = MediaType.APPLICATION_JSON_VALUE)
class FinanceController {

  private static final String PROBLEM = "application/problem+json";

  private final ReadReferenceData referenceData;
  private final PreviewOrder previewOrder;
  private final ManagePreviews managePreviews;
  private final PlaceOrder placeOrder;

  FinanceController(
      ReadReferenceData referenceData, PreviewOrder previewOrder, ManagePreviews managePreviews, PlaceOrder placeOrder) {
    this.referenceData = referenceData;
    this.previewOrder = previewOrder;
    this.managePreviews = managePreviews;
    this.placeOrder = placeOrder;
  }

  @GetMapping("/instruments")
  List<InstrumentDto> instruments() {
    return referenceData.instruments().stream().map(InstrumentDto::from).toList();
  }

  @GetMapping("/cash-account")
  CashAccountDto cashAccount() {
    return CashAccountDto.from(referenceData.cashAccount());
  }

  /** Keys are {@code "USD->EUR"}: 1 unit of the first currency in the second. */
  @GetMapping("/rates")
  Map<String, BigDecimal> rates() {
    return referenceData.rates().asMap();
  }

  @PostMapping("/orders/previews")
  @ApiResponse(responseCode = "200", description = "The stored preview (it replaces the client's pending one), or a business rejection with a reason.")
  @ApiResponse(
      responseCode = "400",
      description = "Malformed draft: unknown instrument or cash account, or a quantity the client should have blocked (see issues).",
      content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  PreviewResponse preview(@Valid @RequestBody OrderDraftRequest request) {
    return switch (previewOrder.execute(Drafts.toCommand(request))) {
      case PreviewOrder.Ok ok -> PreviewResponse.Ok.from(PreviewDto.from(ok.preview(), ok.instrumentName()));
      case PreviewOrder.Rejected rejected -> RejectionDto.of(reason(rejected.reason()));
    };
  }

  @GetMapping("/orders/previews/pending")
  @ApiResponse(responseCode = "200", description = "The client's pending preview.")
  @ApiResponse(responseCode = "204", description = "Nothing pending.", content = @Content)
  ResponseEntity<PreviewDto> pending() {
    return managePreviews
        .pending()
        .map(v -> ResponseEntity.ok(PreviewDto.from(v.preview(), v.instrumentName())))
        .orElseGet(() -> ResponseEntity.noContent().build());
  }

  @GetMapping("/orders/previews/{previewId}")
  @ApiResponse(responseCode = "200", description = "The preview.")
  @ApiResponse(responseCode = "400", description = "Malformed id.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "404", description = "Unknown, someone else's, discarded or replaced.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "409", description = "Already confirmed: the body replays the first decision and the draft.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "410", description = "Expired: the body carries the draft.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  PreviewDto preview(@PathVariable @Pattern(regexp = ApiPaths.PREVIEW_ID) String previewId) {
    ManagePreviews.View view = managePreviews.get(previewId);
    return PreviewDto.from(view.preview(), view.instrumentName());
  }

  @DeleteMapping("/orders/previews/{previewId}")
  @ApiResponse(responseCode = "204", description = "Discarded (or it had already expired).", content = @Content)
  @ApiResponse(responseCode = "404", description = "Unknown, someone else's, discarded or replaced.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "409", description = "Already confirmed.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  ResponseEntity<Void> discard(@PathVariable @Pattern(regexp = ApiPaths.PREVIEW_ID) String previewId) {
    managePreviews.discard(previewId);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/orders")
  @ApiResponse(responseCode = "200", description = "The order was placed, or the bank rejected it with a reason (the preview is used either way).")
  @ApiResponse(responseCode = "400", description = "Malformed request, or the required consent was not accepted (issues: consent-required).", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "404", description = "No such preview for this client.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "409", description = "Already confirmed: the body replays the first decision.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "410", description = "Expired: the body carries the draft.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  PlaceOrderResponse place(@Valid @RequestBody PlaceOrderRequest request) {
    return switch (placeOrder.execute(request.previewId(), request.consentAccepted())) {
      case PlaceOrder.Placed placed ->
          new PlaceOrderResponse.Accepted(
              PlaceOrderResponse.AcceptedOutcome.accepted,
              placed.orderId(),
              PlaceOrderResponse.Status.valueOf(placed.status().name().toLowerCase(Locale.ROOT)));
      case PlaceOrder.Rejected rejected -> RejectionDto.of(reason(rejected.reason()));
    };
  }

  static RejectionDto.Reason reason(RejectionReason reason) {
    return RejectionDto.Reason.valueOf(reason.name());
  }
}
