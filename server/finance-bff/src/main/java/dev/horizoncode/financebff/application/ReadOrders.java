package dev.horizoncode.financebff.application;

import java.util.List;
import org.springframework.stereotype.Service;

/** Use case: the client's order list and one order, after settling what the bank executed. */
@Service
public class ReadOrders {

  private final OrderBookPort orders;
  private final SettleOrders settle;
  private final CurrentClientPort currentClient;

  public ReadOrders(OrderBookPort orders, SettleOrders settle, CurrentClientPort currentClient) {
    this.orders = orders;
    this.settle = settle;
    this.currentClient = currentClient;
  }

  /** Newest first. Previews are never orders: they don't appear here. */
  public List<OrderBookPort.StoredOrder> list() {
    String clientId = currentClient.clientId();
    settle.settle(clientId);
    return orders.list(clientId);
  }

  public OrderBookPort.StoredOrder get(String orderId) {
    String clientId = currentClient.clientId();
    settle.settle(clientId);
    return orders.find(clientId, orderId).orElseThrow(() -> new OrderNotFoundException(orderId));
  }
}
