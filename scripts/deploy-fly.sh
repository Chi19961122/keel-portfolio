#!/usr/bin/env bash
# Manual only. Never run against a private instance or a database-backed deployment.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
mode=${1:-}
app=${2:-}
if [[ $# != 2 || ! "$mode" =~ ^(create|update)$ || ! "$app" =~ ^keel-portfolio-[a-z0-9][a-z0-9-]{0,33}[a-z0-9]$ ]]; then
  echo 'Usage: bash scripts/deploy-fly.sh create|update keel-portfolio-<unique-name>' >&2
  exit 2
fi
cli="$(command -v flyctl || command -v fly)" || { echo 'Install flyctl first.' >&2; exit 1; }
"$cli" auth whoami >/dev/null
docker info >/dev/null
"$cli" config validate --strict -a "$app" -c fly.toml
if [[ "$mode" == create ]]; then
  # A name collision must stop here. Never treat it as permission to deploy to an existing app.
  "$cli" apps create "$app" --org "${FLY_ORG:-personal}" --network "$app"
else
  "$cli" status -a "$app"
fi
"$cli" deploy -a "$app" -c fly.toml --ha=false --local-only --strategy immediate
"$cli" machines list -a "$app"
curl --fail --silent --show-error --max-time 60 --retry 2 --retry-delay 5 "https://$app.fly.dev/health" | grep -qx ok
printf 'Ready: https://%s.fly.dev/\n' "$app"
