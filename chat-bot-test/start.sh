#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
state_dir="${GUARANA_STATE_DIR:-$PWD/state}"
mkdir -p -- "$state_dir"
export GUARANA_STATE_DIR="$state_dir"
export GUARANA_LOCK_HELD=1
# Linux kernel lock is released on exit, SIGKILL, OOM or reboot; never unlink the lock inode.
exec flock --no-fork --nonblock "$state_dir/run.lock" node faq-only.js
