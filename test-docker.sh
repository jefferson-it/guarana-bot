#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
docker compose -f compose.yaml config --quiet
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,noexec,nosuid,nodev,size=128m,mode=1777 --pids-limit 128 --memory 384m --cpus 1.5 guarana/faq:local sh -ec 'test "$(id -u)" = 1001; command -v flock >/dev/null; node --test test/faq-only.test.js test/support.test.js test/presence.test.js test/self-name.test.js'
echo 'Testes offline concluídos. Nenhum serviço real iniciado.'
