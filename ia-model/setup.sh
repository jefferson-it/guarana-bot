#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
python3 -c 'from supervisor import gaming, safe_to_start, memory_mb, pressure; import json; c=json.load(open("games.json")); assert gaming(c)=="idle" and safe_to_start("idle",False,memory_mb(),pressure("cpu"),pressure("memory")), "Feche jogos e libere recursos antes da instalação"'
docker compose pull --policy missing
trap 'docker compose stop -t 5 ollama' EXIT
docker compose up -d --wait --wait-timeout 90
echo "Ollama pronto. Baixando modelo local..."
docker compose exec -T ollama ollama pull qwen2.5:0.5b-instruct-q4_K_M
docker compose exec -T ollama ollama pull qwen2.5:1.5b-instruct-q4_K_M
docker compose exec -T ollama ollama pull qwen2.5:3b-instruct-q4_K_M
python3 -m unittest discover -s tests -v
