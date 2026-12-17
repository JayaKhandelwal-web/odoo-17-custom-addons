#!/bin/bash
# Run ON the CCTV server as root, from the folder that holds gateway/ recorder/ docker-compose.yml Caddyfile.
# Idempotent: safe to run again. Prints NO secrets.
set -euo pipefail
ODOO_URL="${ODOO_URL:-https://annapurnatravels.co.in}"
CCTV_HOST="${CCTV_HOST:-cctv.annapurnatravels.co.in}"
DATA_DEV=/dev/disk/by-id/google-cctv-data

echo "== docker"
if ! command -v docker >/dev/null; then
	apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io docker-compose-v2 >/dev/null
fi
systemctl enable --now docker >/dev/null 2>&1

echo "== data disk"
mkdir -p /srv/cctv
if ! mountpoint -q /srv/cctv; then
	if ! blkid "$DATA_DEV" >/dev/null 2>&1; then mkfs.ext4 -q -m 0 -L cctv-data "$DATA_DEV"; fi
	UUID=$(blkid -s UUID -o value "$DATA_DEV")
	grep -q "$UUID" /etc/fstab || echo "UUID=$UUID /srv/cctv ext4 defaults,nofail 0 2" >> /etc/fstab
	mount /srv/cctv
fi
mkdir -p /srv/cctv/recordings && chown 101:101 /srv/cctv/recordings
df -h /srv/cctv | tail -1

echo "== settings"
cd /opt/cctv
if [ ! -f .env ]; then
	umask 077
	printf 'RECORDER_TOKEN=%s\nODOO_URL=%s\nCCTV_HOST=%s\nGRACE_SECONDS=180\n' "$(openssl rand -hex 24)" "$ODOO_URL" "$CCTV_HOST" > .env
	echo ".env created (token generated, not shown)"
else
	echo ".env already exists, kept"
fi
chmod 600 .env

echo "== start"
docker compose up -d --build
docker compose ps
