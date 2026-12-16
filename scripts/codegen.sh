#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK_MODE=false
if [[ "${1:-}" == "--check" ]]; then
  CHECK_MODE=true
fi

generate_into() {
  local target_dir="$1"
  local ts_dir="$target_dir/ts"
  local py_dir="$target_dir/python"

  rm -rf "$ts_dir" "$py_dir"
  mkdir -p "$ts_dir" "$py_dir"

  node "$ROOT_DIR/scripts/codegen-ts.mjs" "$ts_dir"

  uv run datamodel-codegen \
    --input "$ROOT_DIR/schema/documents" \
    --input-file-type jsonschema \
    --output "$py_dir" \
    --output-model-type pydantic_v2.BaseModel \
    --target-python-version 3.12 \
    --use-standard-collections \
    --use-union-operator \
    --use-annotated \
    --use-schema-description \
    --use-title-as-name \
    --disable-timestamp \
    --snake-case-field \
    --allow-population-by-field-name \
    --collapse-root-models \
    --enum-field-as-literal all \
    --formatters isort

  uv run ruff format --config "$ROOT_DIR/pyproject.toml" --no-cache --quiet "$py_dir"

  cat > "$py_dir/__init__.py" <<'EOF'
"""AUTO-GENERATED from schema/documents/*.schema.json. DO NOT EDIT MANUALLY."""

from . import commands_schema, common_schema, schematic_schema, simulation_config_schema, symbol_schema

__all__ = [
    "commands_schema",
    "common_schema",
    "schematic_schema",
    "simulation_config_schema",
    "symbol_schema",
]
EOF
}

if [[ "$CHECK_MODE" == "true" ]]; then
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT
  generate_into "$TMP_DIR"
  if ! diff -ru -x '__pycache__' -x '*.pyc' "$ROOT_DIR/schema/generated" "$TMP_DIR"; then
    echo "ERROR: schema/generated is out of date. Run ./scripts/codegen.sh" >&2
    exit 1
  fi
  echo "OK: schema/generated is up to date."
else
  generate_into "$ROOT_DIR/schema/generated"
  echo "OK: generated TS and Python models into schema/generated/"
fi
