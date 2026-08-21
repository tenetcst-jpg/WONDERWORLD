# WEFCS v1.0 — Locked

- Missing tenant context fails closed.
- PostgreSQL RLS is forced on protected family tables.
- Important mutations, audit references, idempotency results and outbox events commit atomically.
- The emergency state is independently signed and checked before sensitive execution.
- Domain layers may not import HTTP, ORM, Redis or provider SDKs.
- Secrets and private child content never enter source control or ordinary logs.
