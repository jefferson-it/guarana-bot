#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
dir="$PWD/models"
mkdir -p -- "$dir"
revision=2b33625727f94d117e9896bec2521d8fa030caa2
sha=8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689
model="$dir/image-safety-classifier-xs.onnx"
tmp="$(mktemp "$dir/.onnx.XXXXXX")"
trap 'rm -f -- "$tmp"' EXIT
if [[ ! -f "$model" ]] || ! printf '%s  %s\n' "$sha" "$model" | sha256sum --check --status; then
 curl --fail --location --silent --show-error --proto '=https' --proto-redir '=https' --max-time 60 --max-filesize 14000000 \
 "https://huggingface.co/OwenElliott/image-safety-classifier-xs/resolve/$revision/onnx/image-safety-classifier-xs.onnx" -o "$tmp"
 [[ "$(stat -c '%s' "$tmp")" == 13137569 ]]
 printf '%s  %s\n' "$sha" "$tmp" | sha256sum --check --status
 mv -- "$tmp" "$model"
fi
printf 'Modelo verificado: %s\n' "$model"
