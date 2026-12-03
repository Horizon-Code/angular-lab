import { describe, expect, it } from 'vitest';
import { orderSteps, stepPosition } from './index';

describe('order steps — the step indicator counts only the steps the client sees', () => {
  it('BR-10: without consent there is no documents step and the journey has 3 steps', () => {
    expect(orderSteps(false)).toEqual(['order', 'review', 'confirmation']);
    expect(stepPosition('review', false)).toEqual({ number: 2, total: 3 });
    expect(stepPosition('confirmation', false)).toEqual({ number: 3, total: 3 });
    expect(stepPosition('documents', false)).toBeNull();
  });

  it('BR-10: with consent the documents step is shown and counted (4 steps)', () => {
    expect(orderSteps(true)).toEqual(['order', 'review', 'documents', 'confirmation']);
    expect(stepPosition('review', true)).toEqual({ number: 2, total: 4 });
    expect(stepPosition('documents', true)).toEqual({ number: 3, total: 4 });
    expect(stepPosition('confirmation', true)).toEqual({ number: 4, total: 4 });
  });
});
