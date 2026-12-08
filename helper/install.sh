#!/usr/bin/env bash
# Installs the Lunii helper as a user service (starts with the session, no root needed).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node)"
UNIT="$HOME/.config/systemd/user/my-lunii-helper.service"
mkdir -p "$(dirname "$UNIT")"
cat > "$UNIT" <<UNITEOF
[Unit]
Description=Assistant Ma Lunii (éjection de la Lunii depuis l'app)

[Service]
ExecStart=$NODE $DIR/lunii-helper.mjs
Restart=on-failure

[Install]
WantedBy=default.target
UNITEOF
systemctl --user daemon-reload
systemctl --user enable --now my-lunii-helper.service
echo "Assistant installé : $(curl -s http://127.0.0.1:47321/status || echo 'pas encore prêt')"
