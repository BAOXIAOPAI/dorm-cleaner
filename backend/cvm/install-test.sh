#!/bin/sh
# Run as root on the dedicated trial CVM, from an unpacked release directory.
# Additive, ledgered migrations only. Back up existing data before changing schema.
set -eu
test "$(id -u)" = 0
release=$(pwd)
case "$release" in /opt/susu-cvm/releases/*) ;; *) echo 'Requires /opt/susu-cvm/releases/<version>'; exit 1;; esac
test -f bootstrap.sql
test -d node_modules/pg
for account in susu_api susu_worker; do
  id "$account" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$account"
done
# Native PG is local-only and modestly sized. Keep upstream files intact.
install -d -m 755 /etc/postgresql/18/main/conf.d
pgconfig=$(mktemp)
trap 'rm -f "$pgconfig"' EXIT
cat > "$pgconfig" <<'EOF'
listen_addresses = ''
max_connections = 24
shared_buffers = '128MB'
work_mem = '4MB'
maintenance_work_mem = '32MB'
effective_cache_size = '512MB'
password_encryption = 'scram-sha-256'
EOF
if ! cmp -s "$pgconfig" /etc/postgresql/18/main/conf.d/susu-cvm.conf; then
  install -m 644 "$pgconfig" /etc/postgresql/18/main/conf.d/susu-cvm.conf
  systemctl restart postgresql@18-main
fi
if ! runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_database WHERE datname='susu_cvm_test'" | /usr/bin/grep -q 1; then
  runuser -u postgres -- createdb susu_cvm_test
  runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -d susu_cvm_test -f "$release/bootstrap.sql"
else
  # Existing data is never overwritten; require an exact known schema marker.
  test "$(runuser -u postgres -- psql -X -tAc 'SELECT version FROM cvm_auth.schema_version' -d susu_cvm_test)" = cvm-test-1
  install -d -m 700 -o postgres -g postgres /var/backups/susu-cvm
  backup="/var/backups/susu-cvm/pre-realtime-$(date -u +%Y%m%dT%H%M%SZ).dump"
  runuser -u postgres -- sh -c 'umask 077; pg_dump -Fc -d susu_cvm_test -f "$1"; pg_restore --list "$1" >/dev/null' sh "$backup"
  for migration in "$release"/migrations/*.sql; do
    version=$(basename "$migration" .sql)
    # The first additive migration creates the ledger. Its transaction inserts
    # the version atomically; duplicate application fails instead of overwriting.
    applied=$(runuser -u postgres -- psql -X -tAc "SELECT to_regclass('cvm_auth.migrations') IS NOT NULL" -d susu_cvm_test)
    if test "$applied" = t; then
      applied=$(runuser -u postgres -- psql -X -tAc "SELECT count(*) FROM cvm_auth.migrations WHERE version='$version'" -d susu_cvm_test)
      test "$applied" = 0 || continue
    fi
    runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -d susu_cvm_test -f "$migration"
  done
fi
runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -d susu_cvm_test <<'SQL'
REVOKE CONNECT,TEMPORARY ON DATABASE susu_cvm_test FROM PUBLIC;
GRANT CONNECT ON DATABASE susu_cvm_test TO susu_api,susu_worker;
SQL
chown -R root:root "$release"
chmod -R go-w "$release"
previous=$(readlink -f /opt/susu-cvm/current || true)
if test -n "$previous" && test "$previous" != "$release"; then
  ln -sfn "$previous" /opt/susu-cvm/previous
fi
ln -sfn "$release" /opt/susu-cvm/current
install -d -m 700 -o postgres -g postgres /var/backups/susu-cvm
install -m 644 susu-cvm-*.service susu-cvm-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl disable --now susu-cvm-notifications.timer
systemctl stop susu-cvm-notifications.service
systemctl enable --now susu-cvm-api.service susu-cvm-push.service susu-cvm-backup.timer
systemctl restart susu-cvm-api.service
systemctl restart susu-cvm-push.service
curl --fail --silent --retry 10 --retry-connrefused --retry-delay 1 --max-time 3 http://127.0.0.1:8787/healthz
