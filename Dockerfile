# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS node
WORKDIR /opt/sdk-ita
COPY .docker-build/sdk/package.json .docker-build/sdk/package-lock.json ./
RUN npm ci --ignore-scripts --omit=optional --no-audit --no-fund
COPY .docker-build/sdk/index.js .docker-build/sdk/index.d.ts ./

FROM python:3.14-slim-bookworm AS common
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /opt/sdk-ita /opt/sdk-ita
RUN mkdir -p /app \
 && mkdir -p /app/chat-bot-test/node_modules /app/ia-model /state \
 && ln -s /opt/sdk-ita /app/chat-bot-test/node_modules/sdk-ita \
 && chown 1001:1001 /state
WORKDIR /app/chat-bot-test
COPY chat-bot-test/*.js chat-bot-test/*.py chat-bot-test/package.json chat-bot-test/start.sh ./
COPY ia-model/engine.py ia-model/faq_search.py ia-model/knowledge.py ia-model/knowledge.json ia-model/quick_replies.py ia-model/supervisor.py ia-model/games.json /app/ia-model/
COPY chat-bot-test/test/ ./test/
ENV GUARANA_STATE_DIR=/state GUARANA_LOCK_HELD=1
USER 1001:1001

FROM common AS faq
CMD ["flock","--no-fork","--nonblock","/state/run.lock","node","faq-only.js"]

FROM common AS fallback
CMD ["node","fallback.js"]

FROM common AS primary
USER root
COPY chat-bot-test/vision-requirements.lock /tmp/vision-requirements.lock
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libglib2.0-0 util-linux \
 && rm -rf /var/lib/apt/lists/* \
 && python -m venv /opt/vision \
 && /opt/vision/bin/pip install --no-cache-dir --only-binary=:all: -r /tmp/vision-requirements.lock \
 && rm -f /tmp/vision-requirements.lock
COPY chat-bot-test/models/image-safety-classifier-xs.onnx ./models/image-safety-classifier-xs.onnx
RUN chmod 0444 models/image-safety-classifier-xs.onnx && echo '8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689  models/image-safety-classifier-xs.onnx' | sha256sum -c -
ENV GUARANA_VISION_PYTHON=/opt/vision/bin/python GUARANA_RESOURCE_STATUS=/run/guarana-host/status.json
USER 1001:1001
CMD ["flock","--no-fork","--nonblock","/state/run.lock","node","index.js"]
