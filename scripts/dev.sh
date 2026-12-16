#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Starting ArcEDA local development environment (API :8000 + Web :5173)..."
echo "Press Ctrl+C to stop both services."

trap 'kill 0' INT TERM EXIT

ARCEDA_AUTH_MODE=none \
ARCEDA_DATABASE_URL="sqlite:///$ROOT_DIR/data/arceda_dev.db" \
ARCEDA_STORAGE_DIR="$ROOT_DIR/data/storage" \
ARCEDA_PLUGINS_DIRS="[\"$ROOT_DIR/plugins\"]" \
  uv run uvicorn arceda_server.api.app:app --host 127.0.0.1 --port 8000 --reload &

pnpm --filter @arceda/web dev &

wait
