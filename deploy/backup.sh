#!/usr/bin/env bash
# 备份数据：bash deploy/backup.sh [备份目录]
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${1:-/www/backup}"
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$DEST"
tar -czf "$DEST/yuhexuan-$STAMP.tar.gz" -C "$APP_DIR" data public/uploads
find "$DEST" -maxdepth 1 -name 'yuhexuan-*.tar.gz' -mtime +14 -delete 2>/dev/null || true

echo "✓ 备份完成：$DEST/yuhexuan-$STAMP.tar.gz"
