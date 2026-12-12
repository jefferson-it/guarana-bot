#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo '=== Bot e provedores simulados ==='
npm test
echo '=== IA e FAQ ==='
(cd ../ia-model && python3 -m unittest discover -s tests -q)
python3 -m unittest discover -s test -p 'quality_test.py' -q
echo '=== Visão local ==='
.vision-venv/bin/python -m unittest discover -s test -p 'vision_test.py' -q
if [[ "${1:-}" == "--backend" ]]; then
 (cd "$HOME/Desktop/projetos/ita-app/backend" && bash scripts/test-isolated-repositories.sh . -run '^TestBotSDKFullSchemaPostgres$' -count=1)
fi
echo 'Testes concluídos. Nenhuma API externa chamada.'
