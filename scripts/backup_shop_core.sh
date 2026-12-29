#!/usr/bin/env bash
set -euo pipefail
umask 077

PROJECT_DIR="${PROJECT_DIR:-$HOME/mysql-study}"
BACKUP_DIR="${BACKUP_DIR:-$PROJECT_DIR/backups}"
CNF="${CNF:-$HOME/.my-backup.cnf}"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="${BACKUP_DIR}/shop_core-${STAMP}.sql.gz"
TMP="${FILE}.tmp"
LOG="${BACKUP_DIR}/backup.log"

mkdir -p "$BACKUP_DIR"
trap 'rm -f "$TMP"' EXIT

mysqldump --defaults-extra-file="$CNF" \
  --default-character-set=utf8mb4 \
  --single-transaction \
  --quick \
  --triggers \
  --events \
  --set-gtid-purged=OFF \
  --databases shop_core | gzip > "$TMP"

gzip -t "$TMP"
mv "$TMP" "$FILE"

FILE_NAME="$(basename "$FILE")"
(
  cd "$BACKUP_DIR"
  sha256sum "$FILE_NAME" > "${FILE_NAME}.sha256"
)

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'shop_core-*.sql.gz' -mtime +7 -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'shop_core-*.sql.gz.sha256' -mtime +7 -delete

echo "$(date '+%F %T') backup ok: $FILE ($(du -h "$FILE" | cut -f1))" >> "$LOG"
