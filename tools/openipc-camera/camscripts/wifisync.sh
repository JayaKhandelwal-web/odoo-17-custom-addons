#!/bin/sh
# wifisync: picks up a WiFi change that was requested in Odoo (Cofe CCTV > camera > Change WiFi).
# The camera asks Odoo (through its tunnel, via the gateway) every 45 s whether it has work. On a WiFi change it
# tries the new network and, if that does not work, goes back to the old one - so a typed-wrong password can never
# strand the camera. Either way it reports the result to Odoo.
GW=http://10.10.0.1:8091
LOG=/var/log/wifisync.log
log() { echo "$(date +%T) $*" >> $LOG; }
jf() { printf '%s' "$RESP" | sed -n 's/.*"'"$1"'": *"\([^"]*\)".*/\1/p'; }
up_secs() { cut -d. -f1 /proc/uptime; }

online() {
	[ "$(cat /sys/class/net/wlan0/operstate 2>/dev/null)" = up ] || return 1
	gw=$(ip route 2>/dev/null | awk '/^default/ {print $3; exit}')
	[ -n "$gw" ] && ping -c 1 -w 2 "$gw" >/dev/null 2>&1
}
tunnel_ok() { ping -c 1 -w 2 10.10.0.1 >/dev/null 2>&1; }

join() {   # join <ssid> <pass> : 0 = on that network AND reaches the tunnel, 1 = could not join the WiFi, 2 = joined but no tunnel
	ifdown wlan0 >/dev/null 2>&1; sleep 1
	fw_setenv wlanssid "$1"; fw_setenv wlanpass "$2"
	ifup wlan0 >/dev/null 2>&1
	t=0; while [ $t -lt 40 ]; do sleep 2; t=$((t + 2)); online && break; done
	online || return 1
	t=0; while [ $t -lt 30 ]; do tunnel_ok && return 0; sleep 3; t=$((t + 3)); done
	return 2
}

report() {   # report <ok true|false> <message>
	i=0
	while [ $i -lt 20 ]; do
		r=$(curl -s -m 10 -H 'Content-Type: application/json' -d "{\"ok\": $1, \"message\": \"$2\", \"job\": \"$job\"}" $GW/camera/wifi_result 2>/dev/null)
		case "$r" in *'"ok": true'*|*'"error": "no change waiting"'*) return 0 ;; esac
		i=$((i + 1)); sleep 10
	done
	return 1
}

while :; do
	sleep 45
	RESP=$(curl -s -m 10 -H 'Content-Type: application/json' -d '{}' $GW/camera/poll 2>/dev/null)
	job=$(jf job); [ -n "$job" ] || continue
	ssid=$(jf ssid_b64 | base64 -d 2>/dev/null); pass=$(jf pass_b64 | base64 -d 2>/dev/null)
	[ -n "$ssid" ] || { report false "empty WiFi name"; continue; }
	old_ssid=$(fw_printenv -n wlanssid 2>/dev/null); old_pass=$(fw_printenv -n wlanpass 2>/dev/null)
	log "WiFi change requested to '$ssid' (job $job)"
	: > /tmp/wifi_switching           # tells the QR watcher not to step in while we switch
	join "$ssid" "$pass"; rc=$?
	if [ $rc = 0 ]; then
		log "joined '$ssid'"
		rm -f /tmp/wifi_switching
		report true "joined"
	else
		log "could not use '$ssid': going back to '$old_ssid'"
		join "$old_ssid" "$old_pass" >/dev/null 2>&1
		rm -f /tmp/wifi_switching
		if [ $rc = 2 ]; then
			report false "joined the WiFi but could not reach the CCTV server from it (check the server address is reachable from that network)"
		else
			report false "could not join the WiFi - wrong password, out of range, or a 5 GHz network (cameras need 2.4 GHz)"
		fi
	fi
done
