#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
mkdir -p ia-model/runtime
chmod 755 ia-model/runtime
for name in .env .env.fallback; do
  file="chat-bot-test/$name"
  if [[ ! -e "$file" ]]; then
    example="chat-bot-test/$name.example"
    [[ "$name" != .env ]] || example=chat-bot-test/.env.example
    install -m 600 "$example" "$file"
  fi
  chmod 600 "$file"
done
docker compose -f compose.yaml config --quiet
echo 'Contexto Docker preparado. Nenhum serviço iniciado.'
