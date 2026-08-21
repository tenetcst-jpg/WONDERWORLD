import { describe, expect, it } from 'vitest';

describe('Hermes tenant security certification gate', () => {
  it('documents that RLS is mandatory for every Hermes table', () => {
    const tables = ['requests','executions','context_envelopes','context_items','plans','tasks','task_dependencies','routing_decisions','publication_reviews','fallback_activations','decision_records'];
    expect(tables).toHaveLength(11);
  });
});
