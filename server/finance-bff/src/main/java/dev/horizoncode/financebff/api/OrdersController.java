package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.application.ChangeOrder;
import dev.horizoncode.financebff.application.ReadOrders;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The order list (phase 7): read, modify and cancel placed orders. Previews never appear here. Every
 * change carries the version the client read; the server answers 409 with the order as it is now
 * when it changed in between (executed, modified or cancelled elsewhere).
 */
@RestController
@Validated
@RequestMapping(path = ApiPaths.BASE + "/orders", produces = MediaType.APPLICATION_JSON_VALUE)
class OrdersController {

  private static final String PROBLEM = "application/problem+json";

  private final ReadOrders readOrders;
  private final ChangeOrder changeOrder;

  OrdersController(ReadOrders readOrders, ChangeOrder changeOrder) {
    this.readOrders = readOrders;
    this.changeOrder = changeOrder;
  }

  @GetMapping
  @ApiResponse(responseCode = "200", description = "The client's orders, newest first; empty when there are none.")
  List<OrderDto> list() {
    return readOrders.list().stream().map(OrderDto::from).toList();
  }

  @GetMapping("/{orderId}")
  @ApiResponse(responseCode = "200", description = "The order.")
  @ApiResponse(responseCode = "404", description = "Unknown or someone else's.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  OrderDto get(@PathVariable @Pattern(regexp = ApiPaths.ORDER_ID) String orderId) {
    return OrderDto.from(readOrders.get(orderId));
  }

  @PatchMapping(path = "/{orderId}", consumes = MediaType.APPLICATION_JSON_VALUE)
  @ApiResponse(responseCode = "200", description = "The modified order.")
  @ApiResponse(responseCode = "400", description = "Malformed, or breaks the modification rules (detail says which; issues for quantity).", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "404", description = "Unknown or someone else's.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "409", description = "Changed since read (order-changed) or no longer changeable (order-not-changeable): the body carries the order as it is now.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "422", description = "The bank refused the modification (reason); the order stays as it was and is in the body.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  OrderDto modify(
      @PathVariable @Pattern(regexp = ApiPaths.ORDER_ID) String orderId, @Valid @RequestBody OrderChangeRequests.Modify request) {
    return switch (changeOrder.modify(orderId, new ChangeOrder.Amendment(request.quantity(), request.price(), request.expectedVersion()))) {
      case ChangeOrder.Changed changed -> OrderDto.from(changed.order());
      case ChangeOrder.Rejected rejected -> throw new ModificationRejected(rejected);
    };
  }

  @PostMapping(path = "/{orderId}/cancellation", consumes = MediaType.APPLICATION_JSON_VALUE)
  @ApiResponse(responseCode = "200", description = "The cancelled order. What had already executed stays executed.")
  @ApiResponse(responseCode = "404", description = "Unknown or someone else's.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  @ApiResponse(responseCode = "409", description = "Changed since read, or already executed or cancelled: the body carries the order as it is now.", content = @Content(mediaType = PROBLEM, schema = @Schema(implementation = ProblemDto.class)))
  OrderDto cancel(@PathVariable @Pattern(regexp = ApiPaths.ORDER_ID) String orderId, @Valid @RequestBody OrderChangeRequests.Cancel request) {
    return OrderDto.from(changeOrder.cancel(orderId, request.expectedVersion()));
  }

  /** Carries a refused modification to the Problem Details advice (422). */
  static final class ModificationRejected extends RuntimeException {
    private final transient ChangeOrder.Rejected rejected;

    ModificationRejected(ChangeOrder.Rejected rejected) {
      super("The bank refused the modification");
      this.rejected = rejected;
    }

    ChangeOrder.Rejected rejected() {
      return rejected;
    }
  }
}
