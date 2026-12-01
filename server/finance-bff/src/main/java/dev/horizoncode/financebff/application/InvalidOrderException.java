package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.OrderIssue;
import java.util.List;

/**
 * A draft with issues the client could have caught itself (e.g. a fractional quantity). The
 * frontend blocks these, so if one arrives the request is malformed.
 */
public class InvalidOrderException extends RuntimeException {

  private final List<OrderIssue> issues;

  public InvalidOrderException(List<OrderIssue> issues) {
    super("Invalid order: " + issues);
    this.issues = List.copyOf(issues);
  }

  public List<OrderIssue> issues() {
    return issues;
  }
}
