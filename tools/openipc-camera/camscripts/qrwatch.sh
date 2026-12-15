#!/bin/sh
# qrwatch: when the camera has no working network, look for a WiFi QR code (made by Odoo > Connect Camera)
# through the lens, join that WiFi, and say what happened in Hindi. Runs forever from /etc/init.d/S96announce.
# Only active while the camera is OFFLINE, so nobody can re-point a working camera by showing it a code.
DIR=${DIR:-/etc/announce}
QRBIN=${QRBIN:-/usr/sbin/qrwifi}
LOG=/var/log/qrwatch.log
LOST_AFTER=${LOST_AFTER:-25}            # no WiFi for this long: say "WiFi not found" ...
LOST_EVERY=${LOST_EVERY:-45}            # ... and repeat it this often until the WiFi is back
NOINET_AFTER=${NOINET_AFTER:-60}        # WiFi is up but the internet is not, for this long: say so ...
NOINET_EVERY=${NOINET_EVERY:-60}        # ... and repeat it this often
INET_HOSTS=${INET_HOSTS:-"1.1.1.1 8.8.8.8"}   # addresses used to test the internet (tests override this)
OFFLINE_AFTER=${OFFLINE_AFTER:-90}      # seconds without a network before listening
NOWIFI_AFTER=20                         # ... or this long if no WiFi was ever saved
log() { echo "$(date +%T) $*" >> $LOG; }
up_secs() { cut -d. -f1 /proc/uptime; }

online() {
	[ -e /tmp/wifi_switching ] && return 0     # a WiFi change from Odoo is in progress
	gw=$(ip route 2>/dev/null | awk '/^default/ {print $3; exit}')
	[ -n "$gw" ] && ping -c 1 -w 2 "$gw" >/dev/null 2>&1
}

speak() {   # speak <adpcm file> : wait for majestic's speaker to accept it
	i=0
	while [ $i -lt 20 ]; do
		hc=$("$QRBIN" --adpcm "$1" 2>/dev/null | curl -s -m 15 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/octet-stream' \
			--data-binary @- http://127.0.0.1/play_audio 2>/dev/null)
		[ "$hc" = 200 ] && return 0
		i=$((i + 1)); sleep 2
	done
	return 1
}

apply_wifi() {   # apply_wifi <ssid> <pass>  -> 0 if the camera reached the router
	ifdown wlan0 >/dev/null 2>&1; sleep 1
	fw_setenv wlanssid "$1"; fw_setenv wlanpass "$2"
	ifup wlan0 >/dev/null 2>&1
	t=0
	while [ $t -lt 40 ]; do
		sleep 2; t=$((t + 2))
		[ "$(cat /sys/class/net/wlan0/operstate 2>/dev/null)" = up ] && online && return 0
	done
	return 1
}

inet_ok() {   # can the camera reach the internet (not only the router)?
	for h in $INET_HOSTS; do ping -c 1 -w 3 "$h" >/dev/null 2>&1 && return 0; done
	return 1
}

try_qr() {   # one snapshot + decode. Alternates picture sizes: small is fast, big sees a far/small code.
	case $((n % 2)) in 0) size="width=1280&height=720" ;; *) size="width=640&height=360" ;; esac
	n=$((n + 1))
	curl -s -m 8 -o /tmp/qr.jpg "http://127.0.0.1/image.jpg?$size" || return 1
	"$QRBIN" /tmp/qr.jpg > /tmp/qr.txt 2>/dev/null
	rc=$?
	rm -f /tmp/qr.jpg
	[ $rc = 0 ] || return 1
	grep -q '^S:' /tmp/qr.txt && grep -q '^B:' /tmp/qr.txt || return 1   # must look like the Odoo QR
	return 0
}

handle_qr() {
	ssid=$(sed -n 's/^S://p' /tmp/qr.txt | head -1); pass=$(sed -n 's/^P://p' /tmp/qr.txt | head -1)
	code=$(sed -n 's/^B://p' /tmp/qr.txt | head -1); rm -f /tmp/qr.txt
	[ -n "$ssid" ] || return 1
	[ "$code" = "$last_code" ] && [ "$tried_at" -gt 0 ] && [ $(( $(up_secs) - tried_at )) -lt 60 ] && return 1
	last_code=$code; tried_at=$(up_secs)
	log "QR read: WiFi name '$ssid' (password not logged)"
	[ -r $DIR/qr_read.adpcm ] && speak $DIR/qr_read.adpcm
	old_ssid=$(fw_printenv -n wlanssid 2>/dev/null); old_pass=$(fw_printenv -n wlanpass 2>/dev/null)
	# the QR's one-time code goes to the server when the camera enrols: that is what makes it appear in Odoo by itself
	[ -n "$code" ] && fw_setenv pair_code "$code"
	if apply_wifi "$ssid" "$pass"; then
		log "joined '$ssid'"; return 0     # watch.sh says "WiFi connected" by itself
	fi
	fw_setenv pair_code
	log "could not join '$ssid' - going back to the old settings"
	apply_wifi "$old_ssid" "$old_pass" >/dev/null 2>&1
	[ -r $DIR/qr_fail.adpcm ] && speak $DIR/qr_fail.adpcm
	return 1
}

last_code=""; tried_at=0; n=0
down_since=$(up_secs); last_prompt=0; last_lost=0; inet_down_since=0; last_noinet=0
while :; do
	now=$(up_secs)
	if online; then
		down_since=$now; last_prompt=0; last_lost=0
		# the WiFi is up: is the internet too? If not for a minute, say so.
		if inet_ok; then
			inet_down_since=0; last_noinet=0
		else
			[ "$inet_down_since" = 0 ] && inet_down_since=$(up_secs)
			now=$(up_secs)
			if [ $((now - inet_down_since)) -ge $NOINET_AFTER ] && [ $((now - last_noinet)) -ge $NOINET_EVERY ]; then
				log "WiFi is up but there is no internet"
				[ -r $DIR/no_internet.adpcm ] && speak $DIR/no_internet.adpcm && sleep 4
				last_noinet=$(up_secs)
			fi
		fi
		sleep 5; continue
	fi
	inet_down_since=0; last_noinet=0
	off=$((now - down_since))
	limit=$OFFLINE_AFTER
	saved=$(fw_printenv -n wlanssid 2>/dev/null)
	[ -z "$saved" ] && limit=$NOWIFI_AFTER
	# a WiFi is saved but cannot be found: say so (not when no WiFi was ever saved - then only the QR request below)
	if [ -n "$saved" ] && [ "$off" -ge $LOST_AFTER ] && [ $((now - last_lost)) -ge $LOST_EVERY ]; then
		log "offline: WiFi not found"
		[ -r $DIR/wifi_lost.adpcm ] && speak $DIR/wifi_lost.adpcm && sleep 3
		last_lost=$(up_secs)
	fi
	if [ "$off" -ge "$limit" ]; then
		if [ $((now - last_prompt)) -ge 45 ] && [ $((now - last_lost)) -ge 8 ]; then
			log "offline: asking for a WiFi QR code"
			[ -r $DIR/qr_show.adpcm ] && speak $DIR/qr_show.adpcm
			last_prompt=$(up_secs)
		fi
		try_qr && handle_qr && down_since=$(up_secs)
		sleep 1
	else
		sleep 3
	fi
done
