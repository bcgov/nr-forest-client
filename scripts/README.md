# PR environment ops scripts

Local (authenticated `oc login`) counterparts to what the CI chain does on
every push. They assume the BC Gov Silver cluster, namespace pair
`d2723f-dev` / `d2723f-tools`, and app prefix `nr-forest-client`.

## Why these exist

The E2E data-insertion scenarios (`staffCreate`, `upt_1257`, submission flows)
create clients with fixed fixture identities and can therefore only pass
**once per fresh dataset**. Re-running them against a dirty PR environment
fails with "already exists" behaviour by design. Reset the data before every
intentional re-run — and never run insertion scenarios locally while a CI
user-flows run is hitting the same environment (they race on the same data).

## `pr-oracle-migrate.sh <PR_NUMBER> [BRANCH]`

Runs the `nr-forest-client-tools-migratedb` CronJob as a one-off Job (Flyway
seeding of the Oracle PDB `PR_<number>`), patched exactly like
`.github/workflows/.tools-deploy.yml` does: `BRANCH` (default: current git
branch) and `PR_NUMBER`. Waits for completion and streams the job logs.
This is the "insert" step that must follow any Oracle database recreation.

## `pr-data-reset.sh <PR_NUMBER> [BRANCH]`

Wipes **only data**, keeping all deployments in place:

1. Scales `backend`, `legacy`, `processor` to 0 (frontend keeps serving).
2. `removeDatabase THE PR_<n>` — drops the PDB, app user and service
   (same script the `remove-tools` CI job runs).
3. `createDatabase` + `createAppUser` — the password is read from the tools
   migrate CronJob env at runtime (or `ORACLEDB_PASSWORD` override) and is
   never echoed.
4. Drops BOTH postgres schemas (`nrfc` tables + `public` with
   `flyway_schema_history`) so backend boot replays Flyway V1..V16 from
   scratch. No dump restore: the V scripts contain the full schema + fixture
   data, and the nightly backup dump is data-only INSERTs that would re-add
   clients created by earlier E2E runs.
5. Calls `pr-oracle-migrate.sh` (Oracle seed data) — full mode only; in
   `--postgres-only` mode the next CI push recreates/reseeds Oracle anyway.
6. Starts `legacy` (full mode only), `backend` and `processor` — all three
   before the health wait, matching CI (`.github/workflows/.deploy.yml` scales
   `database, legacy, processor, backend, frontend` before tests run). Backend
   boot is what replays Flyway into postgres.
7. Waits on the backend root `/health` **aggregate** for two consecutive UPs
   (60 tries × 5s), then dumps backend logs and exits 1 if it never gets there.

   `/health` is the only correct gate: it aggregates `LegacyApiHealthIndicator`
   *and* `ProcessorApiHealthIndicator`, so it is 503 DOWN while either has 0
   replicas — which is why `processor` is started in step 6 rather than after
   the wait. Do not swap in `/health/readiness` or `/health/liveness`: backend
   defines no `management.endpoint.health.group` entries, so those are Spring
   Boot's built-in default groups (`readinessState` / `livenessState` only) and
   they return 200 regardless of legacy or processor health.
   Every poll is fault-tolerant by design: an HTML 503 from the route, an empty
   body, a timeout or a failed connection counts as "not UP" (`status=none`) and
   keeps retrying; the HTTP code is logged on stderr so a route-level 503 is
   distinguishable from an app-level DOWN.

Environment overrides: `DEV_NAMESPACE`, `TOOLS_NAMESPACE`, `APP`,
`ORACLEDB_PASSWORD`, `FRONTEND_HOST_OVERRIDE`.

## Typical local loop

```bash
scripts/pr-data-reset.sh 2641              # fresh data (~10 min)
cd e2e && npx bddgen && npx playwright test --grep "Staff Screens"   # insertion tests, once
```
