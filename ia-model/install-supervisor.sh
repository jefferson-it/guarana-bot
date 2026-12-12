#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root="$PWD"
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/guarana-local.service" <<EOF
[Unit]
Description=Guarana local resource supervisor
[Service]
Type=simple
WorkingDirectory=$root
ExecStart=/usr/bin/python3 "$root/supervisor.py"
Restart=on-failure
RestartSec=30
TimeoutStopSec=25
Nice=10
[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now guarana-local.service
