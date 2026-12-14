#!/usr/bin/env bash
# Re-run the PR Oracle data migration (the "insert" cronjob call).
#
# Creates a one-off Job from the nr-forest-client-tools-migratedb CronJob in
# d2723f-tools, patched the same way .tools-deploy.yml does it in CI:
#   - BRANCH env (default "main") -> the branch whose tools image migrations run
#   - PR_NUMBER env (default "0") -> the target PR_<number> Oracle database
#
# Usage: scripts/pr-oracle-migrate.sh <PR_NUMBER> [BRANCH]
#   BRANCH defaults to the current git branch.
set -euo pipefail

PR="${1:?usage: pr-oracle-migrate.sh <PR_NUMBER> [BRANCH]}"
BRANCH="${2:-$(git branch --show-current)}"
NS="${TOOLS_NAMESPACE:-d2723f-tools}"
CRONJOB="nr-forest-client-tools-migratedb"
JOB="migrate-pr${PR}-manual-$(date +%s)"

command -v oc >/dev/null || { echo "oc is not on PATH" >&2; exit 1; }

ESCAPED_BRANCH=$(printf '%s' "$BRANCH" | sed 's/[\/&]/\\&/g')

echo "Rendering ${JOB} from cronjob/${CRONJOB} (branch=${BRANCH}, PR=${PR})"
oc create job --from="cronjob/${CRONJOB}" "${JOB}" -n "${NS}" --dry-run=client -o yaml \
  | sed "s/value: main/value: ${ESCAPED_BRANCH}/" \
  | sed "s/value: \"0\"/value: \"${PR}\"/" \
  | oc apply -n "${NS}" -f -

if oc wait --for=condition=complete "job/${JOB}" -n "${NS}" --timeout=10m; then
  echo "--- migrate job logs (tail) ---"
  oc logs "job/${JOB}" -n "${NS}" | tail -20
  oc delete "job/${JOB}" -n "${NS}" --ignore-not-found
  echo "Oracle data migration complete for PR_${PR}."
else
  echo "Job ${JOB} did not complete within 10m; collecting diagnostics." >&2
  oc logs "job/${JOB}" -n "${NS}" --all-containers=true || true
  oc describe "job/${JOB}" -n "${NS}" || true
  exit 1
fi
