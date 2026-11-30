#!/usr/bin/env bash
# Run the API locally. Default: 127.0.0.1 only. For LAN (phones) use docker compose or TN_HOST=0.0.0.0.
set -euo pipefail
cd "$(dirname "$0")"
exec uv run uvicorn --factory tn.api:default_app \
  --host "${TN_HOST:-127.0.0.1}" --port "${TN_PORT:-8765}" --no-access-log "$@"
