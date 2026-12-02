#!/bin/bash
set -e
export DEBIAN_FRONTEND=noninteractive
dpkg --add-architecture amd64
apt-get update -qq >/dev/null
apt-get install -y -qq libc6:amd64 libstdc++6:amd64 zlib1g:amd64 file >/dev/null 2>&1
CC=/build/firmware/output/host/bin/arm-openipc-linux-musleabi-gcc
ST=/build/firmware/output/host/bin/arm-openipc-linux-musleabi-strip
cd /src/qrsrc
$CC -Os -g0 -static -ffunction-sections -fdata-sections -Wl,--gc-sections -DNDEBUG -I vendor \
  qrwifi.c vendor/quirc.c vendor/identify.c vendor/decode.c vendor/version_db.c -o qrwifi -lm
$ST --strip-all qrwifi
ls -l qrwifi; file qrwifi 2>/dev/null || true
