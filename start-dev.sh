#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/chat-bot-test"
test -f .env && test -f .env.gemini-lab || { echo 'Configure .env e .env.gemini-lab'; exit 1; }
export GUARANA_ENABLE_LIVE=1 GUARANA_ALLOW_PRODUCTION=0 GUARANA_GEMINI_DEV=1
export GUARANA_PRESENCE_ENABLED=1
export GUARANA_LOCK_HELD=1 GUARANA_STATE_DIR="$PWD/state/dev"
# Existing shell variables must not silently replace the local API or bot token.
unset ITA_BOT_BASE_URL ITA_BOT_API_KEY GEMINI_API_KEY GEMINI_API_KEY_2 GEMINI_API_KEY_3
node --env-file=.env --env-file=.env.gemini-lab -e 'const u=new URL(process.env.ITA_BOT_BASE_URL);if(!["localhost","127.0.0.1","[::1]"].includes(u.hostname)||!require("./gemini-keys").readGeminiKeys().length||!/^ita_bot_[a-f0-9]{64}$/.test(process.env.ITA_BOT_API_KEY||""))throw Error("Configure a API local, token dev e chave Gemini");console.log("Guaraná dev: "+u.origin+" | Gemini experimental | somente testes privados");'
mkdir -p "$GUARANA_STATE_DIR"
exec flock --no-fork --nonblock "$GUARANA_STATE_DIR/run.lock" node --env-file=.env --env-file=.env.gemini-lab faq-only.js
