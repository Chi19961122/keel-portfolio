#!/bin/bash
# A private, disposable PostgreSQL cluster for this boot. Never mount a live database here.
set -Eeuo pipefail
umask 077
export PGHOST=/run/keel
export PGDATA
install -d -m 0750 -o postgres -g keel_reader "$PGHOST"
PGDATA="$(gosu postgres mktemp -d /tmp/keel-data.XXXXXXXX)"
db_pid=
web_pid=
shutdown() {
    trap - EXIT TERM INT
    if [[ -n "$web_pid" ]]; then
        kill -TERM "$web_pid" 2>/dev/null || true
        wait "$web_pid" || true
    fi
    if [[ -n "$db_pid" ]]; then
        kill -INT "$db_pid" 2>/dev/null || true
        wait "$db_pid" || true
    fi
    # Only the fresh mktemp directory from this process can be removed.
    if [[ "$PGDATA" =~ ^/tmp/keel-data\.[[:alnum:]]{8}$ ]]; then
        gosu postgres rm -rf -- "$PGDATA"
    fi
}
trap shutdown EXIT
trap 'exit 0' TERM INT

gosu postgres initdb --encoding=UTF8 --locale=C.UTF-8 --auth-local=peer --auth-host=reject --no-sync >/dev/null
gosu postgres postgres -c listen_addresses='' -c unix_socket_directories="$PGHOST" \
    -c hba_file=/app/deploy/pg_hba.conf -c max_connections=12 -c shared_buffers=24MB \
    -c work_mem=1MB -c maintenance_work_mem=16MB -c max_parallel_workers=0 \
    -c jit=off -c timezone=Asia/Taipei -c log_min_messages=warning &
db_pid=$!
for ((i=0; i<150; i++)); do
    if gosu postgres pg_isready -q -d postgres; then break; fi
    kill -0 "$db_pid"
    sleep 0.1
done
gosu postgres createdb keel_demo
gosu postgres dotnet Chi.TradeLog.Api.dll --seed-portfolio >/dev/null
gosu postgres psql -X -q -v ON_ERROR_STOP=1 -d keel_demo -f /app/deploy/roles.sql
unset PGDATA_DIR PGPASSWORD PGSERVICE PGUSER
echo "Keel · database initialized, checking read-only application access"
gosu keel_reader dotnet Chi.TradeLog.Api.dll &
web_pid=$!
wait -n "$db_pid" "$web_pid"
