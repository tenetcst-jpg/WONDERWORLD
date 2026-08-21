# app08 deployment report

Date: 2026-08-19

## Deployed scope

Wonder World is deployed under `/home/app08/apps/wonder-world` using the app08 user's rootless Docker environment. The stack contains the web application, API, background worker, media worker, emergency controller, PostgreSQL, and Redis. One-shot containers initialize runtime directories, apply migrations, and provision the restricted application database role.

No other tenant application, host service, firewall rule, SSH configuration, Docker daemon, or DNS record was changed.

## Exposure

The web application is bound only to `127.0.0.1:18080`. This is intentional: no new public port or hostname was authorized. Public HTTPS exposure must be added later through an approved hostname and the tenant's existing reverse-proxy route.

## Verification

- All expected services are running; PostgreSQL, Redis, API, and emergency control report healthy.
- Homepage returns HTTP 200 and `/health/ready` reports ready.
- All 42 database migrations are registered, through `0042_final_non_3d_integrity`.
- The runtime role `wonder_app` is not a superuser, cannot bypass row-level security, and cannot create databases or roles.
- Live row-level-security suite: 25 of 25 tests passed.
- Live database integration suite: 24 of 24 tests passed.
- Registration, verification, sign-in, token refresh, family creation, child creation, protected reading, logout, and rejected post-logout access were exercised successfully through HTTP.
- The web proxy dynamically resolves the API container after restarts, avoiding stale container-address failures.
- No fatal, panic, uncaught, or unhandled runtime entries were found in the final log check.

## Remaining launch work

This is a private deployment candidate, not a public production launch. Public launch still needs an approved hostname/reverse-proxy route and TLS. The release passport also retains external-provider, chaos, backup-restore, emergency-drill, and browser-accessibility evidence gates. No gate was marked complete without its evidence.
