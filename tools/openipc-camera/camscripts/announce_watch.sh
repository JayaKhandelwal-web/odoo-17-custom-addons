#!/bin/sh
# Camera announcements on its own speaker (Hindi, female voice), through majestic's local /play_audio:
#   1. at every power-up, as soon as the audio system is ready: the welcome (/etc/announce/welcome.adpcm)
#   2. ONCE per Wi-Fi connection, only when the camera is truly connected to the router:
#      associated (interface operstate up) + has an address + the router (default gateway) answers a ping,
#      all three holding for several checks in a row. After a drop, it announces again only if the link
#      was down for at least RECONNECT_AFTER seconds (a real reconnection, not a short flap).
# Files are raw 16-bit mono 8 kHz.
DIR=/etc/announce
RECONNECT_AFTER=30
STABLE_CHECKS=3
up_secs() { cut -d. -f1 /proc/uptime; }

router_connected() {
	[ "$(cat /sys/class/net/wlan0/operstate 2>/dev/null)" = up ] || return 1      # associated with the router
	ifconfig wlan0 2>/dev/null | grep -q 'inet addr:[0-9]' || return 1
	gw=$(ip route 2>/dev/null | awk '/^default/ && /wlan0/ {print $3; exit}')
	[ -n "$gw" ] || gw=$(route -n 2>/dev/null | awk '$1=="0.0.0.0" && $8=="wlan0" {print $2; exit}')
	[ -n "$gw" ] && ping -c 1 -w 2 -I wlan0 "$gw" >/dev/null 2>&1
}

# play FILE SECONDS: retry until the camera accepts it, then wait for it to finish
speak() {
	i=0
	while [ $i -lt 60 ]; do
		code=$(/usr/sbin/qrwifi --adpcm "$1" 2>/dev/null | curl -s -m 15 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/octet-stream' \
			--data-binary @- http://127.0.0.1/play_audio 2>/dev/null)
		if [ "$code" = 200 ]; then sleep "$2"; return 0; fi
		i=$((i + 1)); sleep 2
	done
	return 1
}

[ -r $DIR/welcome.adpcm ] && speak $DIR/welcome.adpcm 4

announced=0     # 1 = this connection has been announced
good=0          # consecutive successful checks
down_since=$(up_secs)
while :; do
	if router_connected; then
		good=$((good + 1))
		if [ "$good" -ge "$STABLE_CHECKS" ] && [ "$announced" = 0 ]; then
			[ -r $DIR/connected.adpcm ] && speak $DIR/connected.adpcm 3
			announced=1
		fi
	else
		good=0
		now=$(up_secs)
		# the moment the link is lost, start timing the outage
		[ "$last_ok" = 1 ] && down_since=$now
		# gone long enough: the next connection counts as a new one and is announced again
		[ $((now - down_since)) -ge $RECONNECT_AFTER ] && announced=0
	fi
	if [ "$good" -ge 1 ]; then last_ok=1; else last_ok=0; fi
	sleep 2
done
