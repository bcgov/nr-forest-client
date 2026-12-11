#!/usr/bin/env bash
# Reset ONLY the data for a PR environment (deployments are kept in place).
#
# Wipes the PR Oracle pluggable database (via the tools legacydb pod) and the
# PostgreSQL schema, then lets the applications reseed themselves in the same
# order CI does it (.tools-deploy.yml): recreate PDB -> create app user ->
# flyway migrate job (Oracle seed data) -> start legacy -> start backend
# (Flyway recreates the postgres schema on boot) -> start processor -> wait on
# the backend root /health aggregate.
#
# The health wait must come LAST, after processor is up: root /health is the
# aggregate and includes ProcessorApiHealthIndicator, so it reports 503 DOWN
# whenever processor has 0 replicas. Gating on /health/readiness or
# /health/liveness instead is NOT a fix - backend defines no
# management.endpoint.health.group entries, so those built-in default groups
# only expose readinessState/livenessState and exclude LegacyApiHealthIndicator
# and ProcessorApiHealthIndicator, i.e. everything this step exists to check.
#
# E2E data-insertion scenarios (staffCreate, upt_1257, ...) may run exactly
# once per fresh dataset - ALWAYS reset before re-running them, and never run
# them locally while a CI user-flows run is hitting the same environment.
#
# Usage: scripts/pr-data-reset.sh <PR_NUMBER> [BRANCH] [--postgres-only]
#   BRANCH defaults to the current git branch (used by the migrate job).
#   --postgres-only skips the Oracle steps (e.g. just before a push, since the
#   CI tools job recreates the PDB anyway) and only resets postgres + backend/
#   processor boot order.
# Requires a valid `oc login` session with access to <base>-dev and <base>-tools.
set -euo pipefail

PR="${1:?usage: pr-data-reset.sh <PR_NUMBER> [BRANCH] [--postgres-only]}"
BRANCH="${2:-$(git branch --show-current)}"
MODE="full"
for arg in "$@"; do [ "${arg}" = "--postgres-only" ] && MODE="postgres"; done
DEV_NS="${DEV_NAMESPACE:-d2723f-dev}"
TOOLS_NS="${TOOLS_NAMESPACE:-d2723f-tools}"
APP="nr-forest-client"
DB="${APP}-${PR}-database"
FRONTEND_HOST="${FRONTEND_HOST_OVERRIDE:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

command -v oc >/dev/null || { echo "oc is not on PATH" >&2; exit 1; }
# curl is only needed by the step 7 poll loop; check it here so a missing binary
# fails before any data is wiped rather than after 60 pointless polls.
command -v curl >/dev/null || { echo "curl is not on PATH" >&2; exit 1; }

oracle_pod() {
  local names
  names=$(oc get pods -n "${TOOLS_NS}" -l "app=${APP}-tools" -l "deployment=${APP}-tools-legacydb" -o jsonpath='{.items[*].metadata.name}')
  echo "${names%% *}"
}

# poll_status <url> -> prints the first "status":"<VALUE>" from a JSON body, or
# nothing at all. Always returns 0: a non-JSON body (a route-level HTML 503), an
# empty body, a timeout and a connection failure are all "no status yet" for the
# caller, never a script-fatal error.
#
# Do NOT write this as `curl ... | grep -o ... | head -1 | cut ...` inside a
# command substitution. With `set -e` + `pipefail` a grep that matches nothing
# exits 1, that makes the assignment itself fail, and the whole script dies on
# the first un-ready poll - silently, before the loop prints "attempt N" or
# reaches the final log dump. (grep also gets SIGPIPE once `head` closes early.)
# So the body is fetched into a variable first, with curl's write-out code
# logged to stderr for diagnostics, and the value pulled out with bash's own
# [[ =~ ]] (no subprocess, nothing to exit non-zero, no SIGPIPE to worry about).
#
# Do NOT reach for `grep -o -m 1` here to take "the first match": -m counts
# matching LINES, not matches, so a single-line body holding several "status"
# fields yields them all and they concatenate into garbage (measured:
# `{"status":"UP","components":{"db":{"status":"DOWN"}}}` -> "UPstatusDOWN",
# which is never "UP" and would fail a HEALTHY backend). [[ =~ ]] is leftmost
# match and captures exactly one value.
poll_status() {
  local url=${1:?poll_status needs a URL} body code value
  # `-w` appends the HTTP code on its own trailing line, so a route-level 503
  # (HTML body) is distinguishable from an app-level DOWN (JSON body). `-m 10`
  # also caps DNS/connect time, so a dead host cannot stretch the 60x5s budget.
  # `|| true` keeps a curl failure from killing the script under `set -e`.
  body=$(curl -s -m 10 -o - -w '\n%{http_code}' "${url}" 2>/dev/null) || true
  if [[ "${body}" == *$'\n'* ]]; then
    code=${body##*$'\n'}
    body=${body%$'\n'*}
  else
    code="n/a"
  fi
  # Tolerates the whitespace Spring Boot's pretty-printer may insert, and the
  # unquoted-colon variants that a naive '"status":"' substring test misses.
  if [[ "${body}" =~ \"status\"[[:space:]]*:[[:space:]]*\"([A-Z_]+)\" ]]; then
    value=${BASH_REMATCH[1]}
  else
    value=""
    echo "no \"status\" field in response (HTTP ${code})" >&2
  fi
  printf '%s' "${value}"
}

# Postgres is touched only by backend and processor; Oracle is touched by
# legacy too. In postgres-only mode leave legacy running.
if [ "${MODE}" = "full" ]; then CONSUMERS="backend legacy processor"; else CONSUMERS="backend processor"; fi

echo "=== 1. Scale down DB consumers (${CONSUMERS}) ==="
for component in ${CONSUMERS}; do
  dep="deployment/${APP}-${PR}-${component}"
  if [ -n "$(oc get "$dep" -n "${DEV_NS}" --ignore-not-found)" ]; then
    echo "Scaling down ${dep}"
    oc scale "$dep" --replicas=0 -n "${DEV_NS}"
  fi
done
for component in ${CONSUMERS}; do
  oc wait --for=delete pod -l "deployment=${APP}-${PR}-${component}" -n "${DEV_NS}" --timeout=120s 2>/dev/null || true
done

if [ "${MODE}" = "full" ]; then
echo "=== 2. Drop the Oracle PDB (database, user and service) ==="
POD=$(oracle_pod)
[ -n "${POD}" ] || { echo "legacydb pod not found in ${TOOLS_NS}" >&2; exit 1; }
oc exec -n "${TOOLS_NS}" "${POD}" -- /opt/oracle/removeDatabase "THE" "PR_${PR}"

echo "=== 3. Recreate the PDB and app user ==="
oc exec -n "${TOOLS_NS}" "${POD}" -- /opt/oracle/createDatabase "PR_${PR}"
ORACLE_PW="${ORACLEDB_PASSWORD:-}"
if [ -z "${ORACLE_PW}" ]; then
  # Same password CI passes from secrets.ORACLEDB_PASSWORD; read it from the
  # tools migrate CronJob env so it never has to be pasted around. Never echo.
  ORACLE_PW=$(oc get cronjob "${APP}-tools-migratedb" -n "${TOOLS_NS}" -o jsonpath='{.spec.jobTemplate.spec.template.spec.containers[0].env[?(@.name=="FLYWAY_PASSWORD")].value}')
fi
[ -n "${ORACLE_PW}" ] || { echo "Could not resolve the Oracle app-user password; set ORACLEDB_PASSWORD." >&2; exit 1; }
oc exec -n "${TOOLS_NS}" "${POD}" -- /opt/oracle/createAppUser "THE" "${ORACLE_PW}" "PR_${PR}"
unset ORACLE_PW
fi

echo "=== 4. Reset the PostgreSQL schemas (backend Flyway rebuilds from V1 on boot) ==="
# Verified in d2723f-dev: BOTH schemas must go. flyway_schema_history lives in
# public (the unqualified V scripts land there); the app tables in nrfc.
# Dropping only nrfc leaves history saying V1..V15 applied => Flyway skips
# them and V16 crashes on missing tables. A full wipe replays V1..V16 (which
# contain the complete schema + fixture data) - no dump restore needed;
# restoring the nightly backup would even re-add clients from earlier E2E runs.
PG_POD=$(oc get pods -n "${DEV_NS}" -l "deployment=${DB}" -o jsonpath='{.items[0].metadata.name}')
oc exec -n "${DEV_NS}" "${PG_POD}" -- sh -c "
  psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" <<SQL
DROP SCHEMA IF EXISTS nrfc CASCADE;
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA nrfc AUTHORIZATION \"\$POSTGRES_USER\";
CREATE SCHEMA public AUTHORIZATION \"\$POSTGRES_USER\";
GRANT ALL ON SCHEMA public TO \"\$POSTGRES_USER\";
SQL"

if [ "${MODE}" = "full" ]; then
echo "=== 5. Seed Oracle data via the migrate job (same as CI) ==="
"${SCRIPT_DIR}/pr-oracle-migrate.sh" "${PR}" "${BRANCH}"
fi

echo "=== 6. Start legacy (full only), backend (seeds postgres on boot), and processor ==="
if [ "${MODE}" = "full" ]; then
  oc scale "deployment/${APP}-${PR}-legacy" --replicas=1 -n "${DEV_NS}"
  oc rollout status "deployment/${APP}-${PR}-legacy" -n "${DEV_NS}" --timeout=900s
fi
oc scale "deployment/${APP}-${PR}-backend" --replicas=1 -n "${DEV_NS}"
oc rollout status "deployment/${APP}-${PR}-backend" -n "${DEV_NS}" --timeout=600s
# processor starts BEFORE the health wait: it is part of the root /health
# aggregate (ProcessorApiHealthIndicator), so with 0 replicas /health is 503
# DOWN forever and step 7 can never succeed. Same bring-up set as CI
# (.deploy.yml scales database, legacy, processor, backend, frontend).
oc scale "deployment/${APP}-${PR}-processor" --replicas=1 -n "${DEV_NS}"
oc rollout status "deployment/${APP}-${PR}-processor" -n "${DEV_NS}" --timeout=600s

echo "=== 7. Wait for the backend health chain (aggregates legacy + processor) ==="
SUFFIX_HOST="${FRONTEND_HOST}"
if [ -z "${SUFFIX_HOST}" ]; then
  SUFFIX_HOST=$(oc get route "${APP}-${PR}-frontend" -n "${DEV_NS}" -o jsonpath='{.spec.host}')
fi
DOMAIN=".${SUFFIX_HOST#*.}"
HEALTH="https://${APP}-${PR}-backend${DOMAIN}/health"
echo "Polling ${HEALTH}"
ups=0
for i in $(seq 1 60); do
  status=$(poll_status "${HEALTH}")
  if [ "${status}" = "UP" ]; then
    ups=$((ups + 1))
    [ "${ups}" -ge 2 ] && { echo "Backend + legacy + processor healthy after $i attempts."; break; }
  else
    ups=0
    echo "attempt $i: status=${status:-none}"
  fi
  sleep 5
done
[ "${ups}" -ge 2 ] || { echo "backend/legacy/processor did not become healthy; inspect:" >&2; oc logs "deployment/${APP}-${PR}-backend" -n "${DEV_NS}" --tail=50 >&2; exit 1; }

echo "PR ${PR} data reset complete: Oracle and PostgreSQL are freshly seeded, deployments untouched."
