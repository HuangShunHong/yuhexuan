#!/usr/bin/env bash
# 雨弦轻站 · 一键安装（systemd）
# 用法：在项目根目录执行  bash deploy/install.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="yuhexuan"
PORT="${PORT:-3000}"

NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
if [ -z "$NODE_BIN" ]; then
  echo "✗ 没有找到 Node.js。请先在宝塔「Node.js版本管理器」安装 v20/v22，或手动安装 Node.js 18+。"
  exit 1
fi

NODE_MAJOR="$("$NODE_BIN" -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "✗ 当前 Node.js 版本为 $("$NODE_BIN" -v)，需要 18 或更高。"
  exit 1
fi

NPM_BIN="${NPM_BIN:-$(command -v npm || true)}"
if [ -z "$NPM_BIN" ] && [ -x "$(dirname "$NODE_BIN")/npm" ]; then
  NPM_BIN="$(dirname "$NODE_BIN")/npm"
fi
if [ -z "$NPM_BIN" ]; then
  echo "✗ 没有找到 npm。"
  exit 1
fi

echo "→ 项目目录：$APP_DIR"
echo "→ Node：$("$NODE_BIN" -v)"
echo "→ 安装依赖（使用 npmmirror 镜像）…"
cd "$APP_DIR"
"$NPM_BIN" install --omit=dev --registry=https://registry.npmmirror.com

echo "→ 写入 systemd 服务…"
SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"
cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=Yuhexuan light station (Node.js)
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=$PORT
ExecStart=$NODE_BIN server.js
Restart=always
RestartSec=3
User=root

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "$APP_NAME" >/dev/null 2>&1 || true
systemctl restart "$APP_NAME"

sleep 1
if systemctl is-active --quiet "$APP_NAME"; then
  echo ""
  echo "✓ 已启动：http://127.0.0.1:$PORT"
  echo "  首次访问请打开 /setup 创建站长账号。"
  echo "  查看日志：journalctl -u $APP_NAME -f"
else
  echo "✗ 启动失败，请执行 journalctl -u $APP_NAME -n 50 查看原因。"
  exit 1
fi
