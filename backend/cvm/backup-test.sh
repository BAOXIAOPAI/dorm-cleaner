#!/bin/sh
set -eu
umask 077
test "$(id -un)" = postgres
target=/var/backups/susu-cvm
test -d "$target"
exec 9>"$target/.backup.lock"
flock -n 9 || exit 0
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dump="$target/susu_cvm_test-$stamp.dump"
trap 'rm -f "$dump.partial"' EXIT
pg_dump -Fc --file="$dump.partial" susu_cvm_test
pg_restore --list "$dump.partial" >/dev/null
mv "$dump.partial" "$dump"
sha256sum "$dump" > "$dump.sha256"
# Retention is limited to this dedicated test-backup directory and naming scheme.
find "$target" -maxdepth 1 -type f -name 'susu_cvm_test-*.dump*' -mtime +7 -delete
echo 'CVM test backup completed'
