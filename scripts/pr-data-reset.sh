#!/usr/bin/env bash
# Reset ONLY the data for a PR environment (deployments are kept in place).
#
# Wipes the PR Oracle pluggable database (via the tools legacydb pod) and the
# PostgreSQL schema, then lets the applications reseed themselves in the same
# order CI does it (.tools-deploy.yml): recreate PDB -> create app user ->
# flyway migrate job (Oracle seed data) -> start legacy -> start backend
# (Flyway recreates the postgres schema on boot) -> start processor.
#
# E2E data-insertion scenarios (staffCreate, upt_1257, ...) may run exactly
# once per fresh dataset - ALWAYS reset before re-running them, and never run
# them locally while a CI user-flows run is hitting the same environment.
#
# Usage: scripts/pr-data-reset.sh <PR_NUMBER> [BRANCH]
#   BRANCH defaults to the current git branch (used by the migrate job).
# Requires a valid `oc login` session with access to <base>-dev and <base>-tools.
set -euo pipefail

PR="${1:?usage: pr-data-reset.sh <PR_NUMBER> [BRANCH]}"
BRANCH="${2:-$(git branch --show-current)}"
DEV_NS="${DEV_NAMESPACE:-d2723f-dev}"
TOOLS_NS="${TOOLS_NAMESPACE:-d2723f-tools}"
APP="nr-forest-client"
DB="${APP}-${PR}-database"
FRONTEND_HOST="${FRONTEND_HOST_OVERRIDE:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

command -v oc >/dev/null || { echo "oc is not on PATH" >&2; exit 1; }

oracle_pod() {
  local names
  names=$(oc get pods -n "${TOOLS_NS}" -l "app=${APP}-tools" -l "deployment=${APP}-tools-legacydb" -o jsonpath='{.items[*].metadata.name}')
  echo "${names%% *}"
}

echo "=== 1. Scale down DB consumers (backend, legacy, processor) ==="
for component in backend legacy processor; do
  dep="deployment/${APP}-${PR}-${component}"
  if [ -n "$(oc get "$dep" -n "${DEV_NS}" --ignore-not-found)" ]; then
    echo "Scaling down ${dep}"
    oc scale "$dep" --replicas=0 -n "${DEV_NS}"
  fi
done
for component in backend legacy processor; do
  oc wait --for=delete pod -l "deployment=${APP}-${PR}-${component}" -n "${DEV_NS}" --timeout=120s 2>/dev/null || true
done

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

echo "=== 4. Reset the PostgreSQL schema (backend Flyway recreates it on boot) ==="
PG_POD=$(oc get pods -n "${DEV_NS}" -l "deployment=${DB}" -o jsonpath='{.items[0].metadata.name}')
oc exec -n "${DEV_NS}" "${PG_POD}" -- sh -c '
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<SQL
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
GRANT ALL ON SCHEMA public TO "$POSTGRES_USER";
SQL'

echo "=== 5. Seed Oracle data via the migrate job (same as CI) ==="
"${SCRIPT_DIR}/pr-oracle-migrate.sh" "${PR}" "${BRANCH}"

echo "=== 6. Start legacy, then backend (seeds postgres on boot) ==="
oc scale "deployment/${APP}-${PR}-legacy" --replicas=1 -n "${DEV_NS}"
oc rollout status "deployment/${APP}-${PR}-legacy" -n "${DEV_NS}" --timeout=900s
oc scale "deployment/${APP}-${PR}-backend" --replicas=1 -n "${DEV_NS}"
oc rollout status "deployment/${APP}-${PR}-backend" -n "${DEV_NS}" --timeout=600s

echo "=== 7. Wait for the backend health chain (aggregates legacy) ==="
SUFFIX_HOST="${FRONTEND_HOST}"
if [ -z "${SUFFIX_HOST}" ]; then
  SUFFIX_HOST=$(oc get route "${APP}-${PR}-frontend" -n "${DEV_NS}" -o jsonpath='{.spec.host}')
fi
DOMAIN=".${SUFFIX_HOST#*.}"
HEALTH="https://${APP}-${PR}-backend${DOMAIN}/health"
echo "Polling ${HEALTH}"
ups=0
for i in $(seq 1 60); do
  status=$(curl -s -m 10 "${HEALTH}" | grep -o '"status":"[A-Z_]*"' | head -1 | cut -d'"' -f4)
  if [ "${status}" = "UP" ]; then
    ups=$((ups + 1))
    [ "${ups}" -ge 2 ] && { echo "Backend + legacy healthy after $i attempts."; break; }
  else
    ups=0
    echo "attempt $i: status=${status:-none}"
  fi
  sleep 5
done
[ "${ups}" -ge 2 ] || { echo "Backend/legacy did not become healthy; inspect:" >&2; oc logs "deployment/${APP}-${PR}-backend" -n "${DEV_NS}" --tail=50 >&2; exit 1; }

echo "=== 8. Start processor ==="
oc scale "deployment/${APP}-${PR}-processor" --replicas=1 -n "${DEV_NS}"
oc rollout status "deployment/${APP}-${PR}-processor" -n "${DEV_NS}" --timeout=600s

echo "PR ${PR} data reset complete: Oracle and PostgreSQL are freshly seeded, deployments untouched."
