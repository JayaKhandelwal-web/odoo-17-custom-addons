#!/bin/sh
# Camera self-enrolment (zero touch). Runs in the background at every boot until the camera is enrolled.
#
#   1. wait for a network + a sane clock
#   2. make a WireGuard key (kept on the camera as enroll_privkey) and ask the server to let us in
#   3. server answers "pending" (a manager must approve) or "approved" with our tunnel address
#   4. store the tunnel settings (wg_*), start the tunnel (OpenIPC's own `wireguard`)
#   5. make a random password for ourselves, tell the server THROUGH THE TUNNEL, then set it on the camera
#   6. mark the camera enrolled (enrolled=1). From then on S98wireguard starts the tunnel at every boot.
#
# Settings in the camera's stored variables (set by provisioning):  enroll_url  enroll_token  serial (optional)
TAG=enroll
log() { logger -t $TAG "$*"; echo "$(date +%T) $*"; }
env_get() { fw_printenv -n "$1" 2>/dev/null; }
jget() { printf '%s' "$RESP" | sed -n 's/.*"'"$1"'": *"\([^"]*\)".*/\1/p'; }

URL=$(env_get enroll_url); TOKEN=$(env_get enroll_token)
[ -n "$URL" ] && [ -n "$TOKEN" ] || { log "not configured (enroll_url/enroll_token missing): nothing to do"; exit 0; }
if [ "$(env_get enrolled)" = 1 ] && [ -n "$(env_get wg_privkey)" ]; then log "already enrolled"; exit 0; fi

# 1. network and clock
until ip route 2>/dev/null | grep -q '^default' && [ "$(date +%Y)" -ge 2026 ]; do sleep 5; done
MAC=$(cat /sys/class/net/wlan0/address 2>/dev/null || cat /sys/class/net/eth0/address)
SERIAL=$(env_get serial); [ -n "$SERIAL" ] || SERIAL=$(echo "$MAC" | tr -d ':')
FW=$(grep -s '^BUILD_ID\|^VERSION=' /etc/os-release | head -1 | cut -d= -f2 | tr -d '"')

# 2. our key
PRIV=$(env_get enroll_privkey)
if [ -z "$PRIV" ]; then PRIV=$(wg genkey); fw_setenv enroll_privkey "$PRIV"; fi
PUB=$(printf '%s' "$PRIV" | wg pubkey)
log "asking to join: serial $SERIAL"

# 3. ask until approved
while :; do
	CODE=$(env_get pair_code)
	RESP=$(curl -s -m 20 -X POST -H 'Content-Type: application/json' \
		-d "{\"token\":\"$TOKEN\",\"serial\":\"$SERIAL\",\"pubkey\":\"$PUB\",\"mac\":\"$MAC\",\"fw\":\"$FW\",\"code\":\"$CODE\"}" "$URL" 2>/dev/null)
	STATUS=$(jget status)
	case "$STATUS" in
		approved) break;;
		pending)  log "waiting for approval";;
		*)        log "no usable answer from the server ($RESP)";;
	esac
	sleep 60
done

fw_setenv pair_code       # the one-time code is used up

# 4. tunnel
IP=$(jget ip); SRVKEY=$(jget server_pubkey); ENDPOINT=$(jget endpoint); ALLOWED=$(jget allowed); ADMINKEY=$(jget admin_ssh_key)
[ -n "$IP" ] && [ -n "$SRVKEY" ] && [ -n "$ENDPOINT" ] && [ -n "$ALLOWED" ] || { log "incomplete answer, will try again at next boot"; exit 1; }
log "approved: tunnel address $IP"
fw_setenv wg_endpoint "$ENDPOINT"; fw_setenv wg_alive 25; fw_setenv wg_pubkey "$SRVKEY"
fw_setenv wg_allowed "$ALLOWED"; fw_setenv wg_address "$IP/32"; fw_setenv wg_privkey "$PRIV"
ADMINKEY=$(printf '%s' "$ADMINKEY" | sed 's/\\n.*$//')
if [ -n "$ADMINKEY" ]; then
	# /root/.ssh is a link to /etc/dropbear on this firmware
	mkdir -p /etc/dropbear && chmod 700 /etc/dropbear
	grep -qsF "$ADMINKEY" /etc/dropbear/authorized_keys || echo "$ADMINKEY" >> /etc/dropbear/authorized_keys
	chmod 600 /etc/dropbear/authorized_keys
	log "admin key installed"
else
	log "no admin key received from Odoo (set jftech_cctv.admin_ssh_pubkey)"
fi
/etc/init.d/S98wireguard start >/dev/null 2>&1
handshake_ok() { h=$(wg show wg0 latest-handshakes 2>/dev/null | awk '{print $2}' | head -1); [ -n "$h" ] && [ "$h" -gt 0 ]; }
i=0; until handshake_ok; do
	i=$((i + 1)); [ $i -gt 30 ] && { log "tunnel did not come up, will try again at next boot"; exit 1; }; sleep 2
done
log "tunnel is up"

# 5. our own password: tell the server through the tunnel first, then apply it
GW=${ALLOWED%%/*}
PW=$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-20)
[ ${#PW} -ge 16 ] || { log "could not make a password"; exit 1; }
i=0; until curl -s -m 15 -X POST -H 'Content-Type: application/json' -d "{\"password\":\"$PW\"}" "http://$GW:8091/camera/hello" | grep -q '"ok": true'; do
	i=$((i + 1)); [ $i -gt 20 ] && { log "the server did not take the password, will try again at next boot"; exit 1; }; sleep 6
done
echo "root:$PW" | chpasswd && log "camera password set" || log "WARNING: could not set the camera password"
PW=""
/etc/init.d/S95majestic restart >/dev/null 2>&1

# 6. done
fw_setenv enrolled 1
fw_setenv enroll_privkey
log "enrolled"
