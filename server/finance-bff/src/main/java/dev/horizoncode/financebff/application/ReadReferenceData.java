package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.util.List;
import org.springframework.stereotype.Service;

/** Use case: the three reads the order ticket needs, for the current client. */
@Service
public class ReadReferenceData {

  private final ReferenceDataPort referenceData;
  private final CurrentClientPort currentClient;
  private final SettleOrders settle;

  public ReadReferenceData(ReferenceDataPort referenceData, CurrentClientPort currentClient, SettleOrders settle) {
    this.referenceData = referenceData;
    this.currentClient = currentClient;
    this.settle = settle;
  }

  /** Held quantities and buying power include what the bank has executed by now. */
  public List<Instrument> instruments() {
    String clientId = currentClient.clientId();
    settle.settle(clientId);
    return referenceData.instruments(clientId);
  }

  public CashAccount cashAccount() {
    String clientId = currentClient.clientId();
    settle.settle(clientId);
    return referenceData.defaultCashAccount(clientId).orElseThrow(NoCashAccountException::new);
  }

  public RateTable rates() {
    return referenceData.rates();
  }
}
