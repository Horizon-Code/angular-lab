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

  public ReadReferenceData(ReferenceDataPort referenceData, CurrentClientPort currentClient) {
    this.referenceData = referenceData;
    this.currentClient = currentClient;
  }

  public List<Instrument> instruments() {
    return referenceData.instruments(currentClient.clientId());
  }

  public CashAccount cashAccount() {
    return referenceData.defaultCashAccount(currentClient.clientId()).orElseThrow(NoCashAccountException::new);
  }

  public RateTable rates() {
    return referenceData.rates();
  }
}
