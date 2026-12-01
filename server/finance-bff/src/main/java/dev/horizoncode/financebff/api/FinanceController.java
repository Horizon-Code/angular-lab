package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.application.ReadReferenceData;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The /api/finance contract. Thin: translates HTTP to use cases and back, nothing else. */
@RestController
@RequestMapping(path = ApiPaths.BASE, produces = MediaType.APPLICATION_JSON_VALUE)
class FinanceController {

  private final ReadReferenceData referenceData;
  private final PreviewOrder previewOrder;
  private final PlaceOrder placeOrder;

  FinanceController(ReadReferenceData referenceData, PreviewOrder previewOrder, PlaceOrder placeOrder) {
    this.referenceData = referenceData;
    this.previewOrder = previewOrder;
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

  @PostMapping("/orders/preview")
  PreviewResponse preview(@Valid @RequestBody OrderDraftRequest request) {
    PreviewOrder.Result result =
        previewOrder.execute(
            new PreviewOrder.Command(
                request.symbol(),
                OrderSide.valueOf(request.side().name().toUpperCase(Locale.ROOT)),
                OrderType.valueOf(request.type().name().toUpperCase(Locale.ROOT)),
                request.quantity(),
                request.price(),
                request.cashAccountId()));
    return switch (result) {
      case PreviewOrder.Ok ok ->
          new PreviewResponse.Ok(
              PreviewResponse.OkOutcome.ok,
              ok.previewId(),
              MoneyDto.from(ok.estimatedTotal()),
              MoneyDto.from(ok.fees()),
              ok.fxRate(),
              ok.consentRequired());
      case PreviewOrder.Rejected rejected -> RejectionDto.of(reason(rejected.reason()));
    };
  }

  @PostMapping("/orders")
  PlaceOrderResponse place(@Valid @RequestBody PlaceOrderRequest request) {
    PlaceOrder.Placed placed = placeOrder.execute(request.previewId());
    return new PlaceOrderResponse.Accepted(
        PlaceOrderResponse.AcceptedOutcome.accepted,
        placed.orderId(),
        PlaceOrderResponse.Status.valueOf(placed.status().name().toLowerCase(Locale.ROOT)));
  }

  private static RejectionDto.Reason reason(RejectionReason reason) {
    return RejectionDto.Reason.valueOf(reason.name());
  }
}
