/**
 * Steps of the buy/sell journey the client sees (domain rule 7, spec
 * banking-review-server-preview BR-10). The documents step exists only when
 * the bank's preview says consent is required; otherwise it is neither shown
 * nor counted.
 */
export type OrderStep = 'order' | 'review' | 'documents' | 'confirmation';

export interface StepPosition {
  /** 1-based position of the step among the steps this client sees. */
  readonly number: number;
  readonly total: number;
}

export function orderSteps(consentRequired: boolean): readonly OrderStep[] {
  return consentRequired ? ['order', 'review', 'documents', 'confirmation'] : ['order', 'review', 'confirmation'];
}

/** Where `step` sits in this client's journey; `null` when the client does not see it. */
export function stepPosition(step: OrderStep, consentRequired: boolean): StepPosition | null {
  const steps = orderSteps(consentRequired);
  const index = steps.indexOf(step);
  return index === -1 ? null : { number: index + 1, total: steps.length };
}
