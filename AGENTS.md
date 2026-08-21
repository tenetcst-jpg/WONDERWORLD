# Wonder World App08 Agent Rules

## Repository

Project: Wonder World
Tenant: app08
Project root: /home/app08/apps/wonder-world

Live Compose:
compose.rootless.yml

This is a live application repository on TENET-HOST.

## Git workflow

- `main` is the stable baseline.
- Never develop directly on `main`.
- Default working branch is `develop`.
- For substantial or risky work, create:
  `codex/<short-task-name>`
  from `develop`.
- Never force-push.
- Never rewrite Git history.
- Never delete `main` or `develop`.
- Commit changes before deployment.
- Push development branches to `origin`.

## Before changing anything

1. Run `git status`.
2. Confirm the current branch.
3. If on `main`, switch to `develop`.
4. Inspect relevant source/config first.
5. Do not assume Docker access authorizes production changes.

## Runtime

Wonder World runs in app08's rootless Docker runtime.

Primary services include:

- web
- api
- worker
- media-worker
- emergency-control
- PostgreSQL
- Redis

Current web binding:

- 127.0.0.1:18080 → container port 80

Do not expose new host ports without explicit approval.

## Secrets and sensitive state

Never read, display, copy, or commit:

- `.env.deploy`
- real `.env*` files
- private keys
- tokens
- credentials
- emergency-control secrets

`.env.example` may be used only to understand variable names.

## Generated and runtime state

Do not treat runtime state as source code.

Important runtime or generated state may include:

- PostgreSQL data
- Redis state
- generated media
- certification runtime output
- emergency-control state
- build output
- caches
- temporary files

Do not delete, reset, overwrite, or migrate these without explicit approval.

## Allowed

- Read and edit repository source files.
- Run non-destructive tests and linters.
- Inspect architecture and configuration.
- Build application images.
- Use app08's rootless Docker runtime.
- Run `docker compose ps`.
- Inspect application logs.
- Create Git development branches.
- Commit source changes.
- Push development branches to origin.
- Review Git diffs and history.

## Forbidden

- Do not use sudo.
- Do not access `/var/run/docker.sock`.
- Do not access another tenant or its Docker runtime.
- Do not modify host SSH configuration.
- Do not modify host firewall rules.
- Do not modify DNS.
- Do not modify host networking.
- Do not modify host-level systemd services.
- Do not read or expose production environment files.
- Do not expose passwords, tokens, keys, or credentials.
- Do not expose new public ports without approval.
- Do not delete Docker volumes.
- Do not run `docker system prune`.
- Do not delete or recreate production databases.
- Do not perform destructive migrations without approval.
- Do not reset Redis destructively.
- Do not delete generated media or emergency-control state without approval.
- Do not automatically deploy after making changes.
- Do not work directly on `main`.

## Production safety

Before any:

- deployment
- service-interrupting restart
- database migration
- database restore
- infrastructure modification
- authentication/security change
- emergency-control change
- media pipeline change
- destructive runtime operation
- port binding change

the agent must:

1. Explain what will change.
2. Explain the risk.
3. Show the exact commands.
4. Provide rollback steps.
5. Wait for explicit approval.

## Git rollback

Git rollback restores source/config only.

PostgreSQL data, Redis state, generated media, emergency state, secrets, and runtime artifacts require separate backup and restore procedures.

## Review role separation

Codex may implement changes.

OpenCode may independently review and test Codex changes but should not automatically modify them unless explicitly instructed.
