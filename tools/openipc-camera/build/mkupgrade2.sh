#!/bin/bash
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq >/dev/null && apt-get install -y -qq u-boot-tools zip xxd >/dev/null 2>&1
mkimage -V | head -1
mkdir -p /work && cd /work
cp /in/openipc.gk7205v200-nor-lite-split.tgz .
export OUTPUTDIR=/outdir
WLANDEV="atbm6012bx-gk7205v200-xm-g4wqbl" SOC="gk7205v200" TOTALMEM="64M" HARDWARE="IPC_GK7205V200_G4-WQ-BL_S38" DEVID="000659SB" FLASH_SIZE="0x800000" /src/xm2oipc.sh 2>&1 | tail -15
ls -la /outdir
