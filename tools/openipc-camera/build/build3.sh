#!/bin/bash
set -e
export DEBIAN_FRONTEND=noninteractive
dpkg --add-architecture amd64
apt-get update -qq
apt-get install -y -qq automake autotools-dev bc build-essential cpio curl file git libncurses-dev libtool lzop make rsync unzip wget libssl-dev python3 python3-pip util-linux ca-certificates whiptail perl libc6:amd64 libstdc++6:amd64 zlib1g:amd64 > /dev/null
uname -m; make --version | head -1
id builder >/dev/null 2>&1 || useradd -m builder
mkdir -p /build && rsync -a --exclude .git --exclude output /src/firmware/ /build/firmware/
chown -R builder /build
runuser -u builder -- bash -c 'cd /build/firmware && make BOARD=gk7205v200_lite' 2>&1 | tee /build/build.log | grep -E --line-buffered '^>>>|Error|error:|\*\*\*'
echo "BUILD EXIT: ${PIPESTATUS[0]}"
ls -la /build/firmware/output/images/ 2>/dev/null || true
