#!/usr/bin/env bash
# WAL-safe Vellum backup. Captures both SQLite DBs and a tarball of uploads/
# covers/profiles into a single dated directory under VELLUM_DATA_DIR/backups.
#
# Designed so weekly Proxmox snapshots of the container rootfs (or any backup
# job pointed at VELLUM_DATA_DIR/backups) will capture a consistent point.
#
# Usage:
#   /opt/vellum/scripts/backup_db.sh            # creates backup, prunes old
#   KEEP_DAYS=30 /opt/vellum/scripts/backup_db.sh
#   VELLUM_DATA_DIR=/somewhere/else /opt/vellum/scripts/backup_db.sh

set -euo pipefail

DATA_DIR="${VELLUM_DATA_DIR:-/var/lib/vellum}"
DB_DIR="$DATA_DIR/db"
BACKUP_ROOT="$DATA_DIR/backups"
KEEP_DAYS="${KEEP_DAYS:-14}"

if [[ ! -d "$DB_DIR" ]]; then
    echo "ERROR: $DB_DIR does not exist" >&2
    exit 1
fi

TS="$(date -u +%Y%m%d-%H%M%S)"
OUT="$BACKUP_ROOT/$TS"
mkdir -p "$OUT"

echo "[backup] target: $OUT"

# Atomic, WAL-safe DB copy via SQLite's online backup API.
for db in vellum.db sessions.db; do
    if [[ -f "$DB_DIR/$db" ]]; then
        echo "[backup] sqlite .backup $db"
        sqlite3 "$DB_DIR/$db" "PRAGMA wal_checkpoint(TRUNCATE);" > /dev/null || true
        sqlite3 "$DB_DIR/$db" ".backup '$OUT/$db'"
        sqlite3 "$OUT/$db" "PRAGMA integrity_check;" > "$OUT/${db%.db}.integrity.txt"
    fi
done

# User-content tarball (uploads/covers/profiles/galleries + top-level files like welcome.md).
content_items=()
for d in uploads covers profiles galleries; do
    [[ -d "$DATA_DIR/$d" ]] && content_items+=("$d")
done
# Top-level loose files we still want in backups (markdown copy, etc.)
for f in welcome.md; do
    [[ -f "$DATA_DIR/$f" ]] && content_items+=("$f")
done
if (( ${#content_items[@]} > 0 )); then
    echo "[backup] tar user-content.tgz (${content_items[*]})"
    tar -czf "$OUT/user-content.tgz" -C "$DATA_DIR" "${content_items[@]}"
fi

# Schema fingerprint so we can detect drift before restoring.
{
    echo "== generated $TS UTC =="
    echo "== tables =="
    sqlite3 "$OUT/vellum.db" ".tables"
    for t in users books posts comments invite_tokens; do
        echo "== $t =="
        sqlite3 "$OUT/vellum.db" "PRAGMA table_info($t);"
    done
} > "$OUT/SCHEMA_FINGERPRINT.txt"

# Prune old.
echo "[backup] pruning backups older than $KEEP_DAYS days"
find "$BACKUP_ROOT" -maxdepth 1 -type d -name '20*' -mtime +"$KEEP_DAYS" -print -exec rm -rf {} +

echo "[backup] done: $OUT"
