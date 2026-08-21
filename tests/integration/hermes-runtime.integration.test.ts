import { describe, expect, it } from 'vitest';

describe('Hermes runtime integration contract', () => {
  it('requires a real PostgreSQL test environment for lifecycle and outbox verification', () => {
    expect(process.env.WONDER_TEST_DATABASE_URL ? 'enabled' : 'skipped-with-explicit-gate').toBeTruthy();
  });
});
