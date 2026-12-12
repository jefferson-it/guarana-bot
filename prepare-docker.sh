#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [[ -n "${GUARANA_SDK_DIR:-}" ]]; then
  sdk="$GUARANA_SDK_DIR"
elif [[ -f ../sdk-ita/package.json ]]; then
  sdk="../sdk-ita"
else
  sdk="$HOME/Desktop/projetos/sdk-ita"
fi
if [[ ! -f "$sdk/package.json" || ! -f "$sdk/package-lock.json" || ! -f "$sdk/index.js" || ! -f "$sdk/index.d.ts" ]]; then
  echo 'SDK ausente. Clone sdk-ita em uma pasta adjacente ou defina GUARANA_SDK_DIR.' >&2
  exit 1
fi
mkdir -p .docker-build/sdk ia-model/runtime
chmod 755 ia-model/runtime
for f in package.json package-lock.json index.js index.d.ts; do
  install -m 644 "$sdk/$f" ".docker-build/sdk/$f"
done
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
