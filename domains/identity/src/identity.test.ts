import { describe, expect, it } from 'vitest';
import { OpaqueTokenService, PasswordHasher } from './index.js';

describe('identity cryptography', () => {
  it('hashes and verifies passwords without storing plaintext', async () => {
    const hasher = new PasswordHasher();
    const encoded = await hasher.hash('a-strong-development-password');
    expect(encoded).not.toContain('a-strong-development-password');
    expect(await hasher.verify('a-strong-development-password', encoded)).toBe(true);
    expect(await hasher.verify('wrong-password', encoded)).toBe(false);
  });

  it('creates opaque tokens and stable hashes', () => {
    const tokens = new OpaqueTokenService();
    const token = tokens.create();
    expect(token.length).toBeGreaterThan(30);
    expect(tokens.hash(token)).toBe(tokens.hash(token));
    expect(tokens.hash(token)).not.toBe(token);
  });
});
