#!/usr/bin/env bash
set -euo pipefail
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm architecture:check
node tests/architecture/sprint8.architecture.test.mjs
pnpm test
pnpm db:migrate
pnpm test:integration
pnpm test:security
pnpm build
pnpm certify:release
