#!/usr/bin/env bash
# Redeploys the API on the server: pull, rebuild, restart, tidy up.
# Run on the server from anywhere: ~/krikbuzz/deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

git pull --ff-only
docker compose -f deploy/docker-compose.yml up -d --build
# Old images pile up with every build; drop the ones no container uses.
docker image prune -f
docker compose -f deploy/docker-compose.yml ps
