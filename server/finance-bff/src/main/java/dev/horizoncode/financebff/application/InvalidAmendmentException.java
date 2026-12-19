package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.OrderAmendment;
import dev.horizoncode.financebff.domain.order.OrderIssue;
import java.util.List;

/** A malformed amendment (400): breaks rule 5 or the order validation rules the client can check. */
public class InvalidAmendmentException extends RuntimeException {

  private final transient OrderAmendment.Problem problem;
  private final transient List<OrderIssue> issues;

  public InvalidAmendmentException(OrderAmendment.Problem problem) {
    super(switch (problem) {
      case NOTHING_LEFT -> "The new quantity must be more than what has already executed.";
      case PRICE_LOCKED -> "Only the remaining quantity of a partly executed order can change.";
      case NO_PRICE_AT_MARKET -> "A market order has no price to change.";
      case NO_CHANGE -> "This change leaves the order as it is.";
    });
    this.problem = problem;
    this.issues = List.of();
  }

  public InvalidAmendmentException(List<OrderIssue> issues) {
    super("The amended order is not valid.");
    this.problem = null;
    this.issues = List.copyOf(issues);
  }

  /** Null when the problem is in the order's own rules (see issues). */
  public OrderAmendment.Problem problem() {
    return problem;
  }

  public List<OrderIssue> issues() {
    return issues;
  }
}
