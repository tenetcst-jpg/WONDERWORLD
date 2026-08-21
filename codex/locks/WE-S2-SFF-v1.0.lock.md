# Wonder Engine Sprint 2 — Secure Family Foundation v1.0

## Status

**IMPLEMENTATION LOCKED**

This lock establishes the canonical Sprint 2 engineering baseline. It does not represent a production Release Passport.

## Locked implementation decisions

- Adult passwords use a memory-hard scrypt hashing implementation and are never recoverable.
- Email-verification and password-recovery tokens are one-time, hashed at rest, expiring and replay-protected.
- Authentication uses opaque access and refresh tokens with server-side revocation.
- Refresh credentials rotate; detected reuse revokes the related token family.
- Password recovery revokes existing sessions after a successful reset.
- Authentication endpoints apply database-backed rate limits and generic account-safe responses.
- Family creation establishes an explicit tenant and family-owner relationship.
- Child records remain family-owned and tenant-scoped.
- Child sessions are capability-restricted and cannot perform parent, consent, export or Founder actions.
- Child-profile mutations require expected versions and reject stale writes.
- Consent is purpose-specific, versioned, auditable and revocable.
- Consent revocation blocks new work and revokes affected active capabilities.
- Policy decisions are explicit, reason-coded and persisted where required.
- PostgreSQL row-level security is forced on protected family, child, consent and policy tables.
- Tenant context is transaction-local and must never leak through pooled connections.
- Important state changes use the Unit of Work, audit references and transactional outbox.
- Sensitive execution continues to check the independent signed emergency state.
- Production never returns development verification or password-reset tokens.
- Core domain code remains isolated from HTTP, ORM, Redis and provider-specific SDKs.

## Passkey lock boundary

Sprint 2 locks the passkey-ready contracts, registration-challenge lifecycle and credential-storage foundation. Full WebAuthn attestation and assertion verification must be implemented through a certified adapter before passkeys are enabled for production authentication.

## Mandatory gates before private alpha

- Execute all migrations against real PostgreSQL.
- Pass integration, RLS, cross-tenant and pooled-connection security tests.
- Complete and certify WebAuthn verification or keep passkey login disabled.
- Connect a production-grade email-delivery adapter.
- Complete concurrency and token-race testing.
- Run backup restoration and emergency-control drills.
- Obtain an independent security review and signed Release Passport.

## Change control

Any change that weakens session rotation, tenant isolation, child authority boundaries, consent revocation, auditability or emergency enforcement requires:

```text
impact analysis
→ security review
→ architecture review
→ updated tests
→ Founder approval when consequential
→ new version
→ recertification
```

## Permanent Sprint 2 rule

> A family identity is not trustworthy merely because login succeeded. Every action must still prove tenant, relationship, purpose, consent, current session authority and emergency permission.
