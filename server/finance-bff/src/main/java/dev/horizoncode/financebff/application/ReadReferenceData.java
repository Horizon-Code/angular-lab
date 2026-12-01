package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.util.List;
import org.springframework.stereotype.Service;

/** Use case: the three reads the order ticket needs. */
@Service
public class ReadReferenceData {

  private final ReferenceDataPort referenceData;

  public ReadReferenceData(ReferenceDataPort referenceData) {
    this.referenceData = referenceData;
  }

  public List<Instrument> instruments() {
    return referenceData.instruments();
  }

  public CashAccount cashAccount() {
    return referenceData.defaultCashAccount();
  }

  public RateTable rates() {
    return referenceData.rates();
  }
}
