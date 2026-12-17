#!/bin/bash
# docker compose with the local CCTV-gateway stand-in included
cd "$(dirname "$0")/../.." && exec docker compose -f docker-compose.yml -f tools/cctv-gateway/compose.local.yml "$@"
