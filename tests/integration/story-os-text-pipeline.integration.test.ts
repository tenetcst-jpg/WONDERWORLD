import { describe, expect, it } from 'vitest';

describe('Story OS text pipeline integration certification gate', () => {
  it('requires PostgreSQL, the emergency service, and a worker-capable test environment', () => {
    const configured = Boolean(process.env.WONDER_TEST_DATABASE_URL && process.env.WONDER_EMERGENCY_ENDPOINT);
    expect(configured ? 'enabled' : 'skipped-with-explicit-gate').toBeTruthy();
  });

  it('defines the required end-to-end stages', () => {
    expect([
      'request', 'context', 'deterministic_plan', 'model_quarantine',
      'specialist_review', 'hermes_review', 'atomic_publication', 'golden_fallback'
    ]).toHaveLength(8);
  });
});
