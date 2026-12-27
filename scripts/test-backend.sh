#!/usr/bin/env bash
# A fresh local PostgreSQL cluster, bound only to loopback. Never reuse a developer connection string.
set -Eeuo pipefail
cd "$(dirname "$0")/../backend"
configuration="${CONFIGURATION:-Release}"
dotnet build -c "$configuration" -m:2 --nologo
export POSTGRES_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
pg=$(docker run -d --rm -p 127.0.0.1::5432 -e POSTGRES_DB=keel_test -e POSTGRES_PASSWORD \
    postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325)
trap 'docker stop -t 2 "$pg" >/dev/null' EXIT
port=$(docker port "$pg" 5432/tcp | cut -d: -f2)
export TRADELOG_TEST_DB="Host=127.0.0.1;Port=$port;Database=keel_test;Username=postgres;Password=$POSTGRES_PASSWORD"
unset POSTGRES_PASSWORD
for ((i=0; i<60; i++)); do
    if docker exec "$pg" pg_isready -q -h 127.0.0.1 -U postgres -d keel_test; then break; fi
    sleep 1
done
dotnet "tests/Chi.TradeLog.ReferenceHost/bin/$configuration/net10.0/Chi.TradeLog.ReferenceHost.dll" --prepare-tests >/dev/null
dotnet test tests/Chi.TradeLog.Tests -c "$configuration" --no-build --nologo --logger 'trx;LogFileName=portfolio.trx' "$@"
grep -q 'notExecuted="0"' tests/Chi.TradeLog.Tests/TestResults/portfolio.trx
