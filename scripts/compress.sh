#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Resolve the CLI once per run. The Node driver invokes this same binary for each stage.
exec npx --yes --prefer-offline --package=@gltf-transform/cli@4.5.1 -- node scripts/compress.mjs "$@"
