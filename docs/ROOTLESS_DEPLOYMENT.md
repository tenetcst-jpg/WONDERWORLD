# Rootless tenant deployment

`compose.rootless.yml` is the isolated VPS deployment definition. It publishes only the family web application on a configurable loopback port. PostgreSQL, Redis, API, workers and emergency control remain on an internal Compose network.

The runtime environment belongs in `.env.deploy`, must be mode `0600`, and must never be committed or included in release archives. The deployment uses named volumes and does not delete or recreate them during an update.

The first launch runs a one-shot initializer for emergency-control keys and writable volume ownership, followed by the forward-only database migrator. Application services start only after those steps and their health checks succeed.

Database ownership and runtime access are deliberately separated. `wonder` owns the schema and runs migrations; `wonder_app` is the only application account and is forced through row-level-security policies. The one-shot `database-access` service creates or rotates that restricted role after migrations and reapplies least-privilege grants without exposing its password.

Production activation still requires an approved HTTPS hostname/reverse-proxy route, real provider credentials and completion of the Release Passport gates. Until then, use `WONDER_ENVIRONMENT=certification` and keep the bind address loopback-only.
