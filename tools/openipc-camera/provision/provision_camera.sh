#!/bin/bash
# provision_camera.sh - convert ONE Cofe / Xiongmai camera to the Annapurna OpenIPC firmware and set it up.
#
#   bash provision_camera.sh                 full run (find camera, flash, set up WiFi)
#   bash provision_camera.sh --ip 192.168.1.20      use this camera address instead of scanning
#   bash provision_camera.sh --post-only --ip IP    camera is ALREADY on OpenIPC: only do the setup (WiFi, unique address, test)
#
# Safe by design:
#   * It only flashes a camera whose model matches this firmware (hardware name + device ID). Anything else is refused.
#   * It asks you to type FLASH before it writes anything. Flashing cannot be undone.
#   * You type the camera password and the WiFi password yourself, in this terminal. Nothing is stored in this script;
#     the WiFi password is sent to the camera only and the log keeps no passwords.
#   * Do ONE camera at a time on a cable.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
LOG="$HERE/logs/provisioned.csv"
SOCK="$HERE/.cam.sock"
SUPPORTED_HARDWARE="IPC_GK7205V200_G4-WQ-BL_S38"
SUPPORTED_DEVID="000659SB"
IP=""; POST_ONLY=0
while [ $# -gt 0 ]; do
	case "$1" in
		--ip) IP="$2"; shift 2;;
		--post-only) POST_ONLY=1; shift;;
		-h|--help) sed -n '2,15p' "$0"; exit 0;;
		*) echo "unknown option $1"; exit 2;;
	esac
done

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  \033[32mOK\033[0m  %s\n' "$*"; }
warn() { printf '  \033[33m!!\033[0m  %s\n' "$*"; }
die()  { printf '\n\033[31mSTOPPED:\033[0m %s\n' "$*"; exit 1; }
port_open() { nc -z -G 2 "$1" "$2" >/dev/null 2>&1; }

lan_prefix() {
	local mine
	mine=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
	[ -n "$mine" ] || die "the Mac is not on a network (no address on en0/en1)."
	echo "${mine%.*}"
}
scan_port() {   # scan_port PORT -> prints IPs on this /24 with that TCP port open
	python3 -I - "$1" "$(lan_prefix)" <<'PY'
import socket, sys, concurrent.futures as cf
port, pre = int(sys.argv[1]), sys.argv[2]
def chk(i):
    ip = '%s.%d' % (pre, i)
    try: socket.create_connection((ip, port), timeout=0.7).close(); return ip
    except OSError: return None
with cf.ThreadPoolExecutor(64) as ex:
    print('\n'.join(r for r in ex.map(chk, range(1, 255)) if r))
PY
}
identify() { python3 -I "$HERE/xm_identify.py" "$1" 2>/dev/null; }

# ---------------------------------------------------------------- post-flash setup (also used on its own)
post_setup() {
	local ip="$1"
	say "Step 4 - set the camera password"
	echo "  Open this page in your browser and choose the camera password (this is the password you will also enter in Odoo):"
	echo "      http://$ip/"
	echo "  If it opens a setup page, set the password there. Press Enter here when that is done."
	read -r _
	say "Step 5 - log in to the camera (type the camera password when asked)"
	rm -f "$SOCK"
	ssh -o StrictHostKeyChecking=accept-new -M -S "$SOCK" -o ControlPersist=20m -fN "root@$ip" || die "could not log in."
	cs() { ssh -S "$SOCK" -o ControlMaster=no "root@$ip" "$@"; }
	cs 'echo logged in as $(whoami)' >/dev/null || die "login did not work."
	ok "logged in"
	local wmac; wmac=$(cs 'cat /sys/class/net/wlan0/address 2>/dev/null' | tr -d '\r' | tr 'A-F' 'a-f')
	[ -n "$wmac" ] || die "this camera has no WiFi interface (wlan0). The firmware's WiFi profile may be missing."
	ok "WiFi chip found, WiFi address $wmac"

	say "Step 6 - WiFi network for this camera"
	local ssid pw1 pw2
	read -r -p "  WiFi name (SSID): " ssid
	[ -n "$ssid" ] || die "no WiFi name given."
	read -r -s -p "  WiFi password: " pw1; echo
	read -r -s -p "  WiFi password again: " pw2; echo
	[ "$pw1" = "$pw2" ] || die "the two WiFi passwords differ."
	[ ${#pw1} -ge 8 ] || die "a WiFi password must be at least 8 characters."
	printf '%s\n%s\n' "$ssid" "$pw1" | cs 'read -r s; read -r p; fw_setenv wlanssid "$s" && fw_setenv wlanpass "$p"' \
		|| die "could not save the WiFi settings."
	pw1=""; pw2=""
	ok "WiFi settings saved on the camera (password not shown or logged)"

	say "Step 7 - unique cable (Ethernet) address, so several cameras never clash"
	local eth; eth=$(echo "$wmac" | awk -F: '{printf "02:%s:%s:%s:%s:%s",$2,$3,$4,$5,$6}')
	cs "fw_setenv ethaddr $eth" || die "could not set the unique address."
	ok "cable address set to $eth"

	say "Step 7b - automatic Odoo enrolment (so the camera appears in Odoo by itself)"
	local eurl etok sn
	eurl="${ENROLL_URL:-}"; etok="${ENROLL_TOKEN:-}"; sn="${SERIAL:-}"
	[ -n "$eurl" ] || read -r -p "  Odoo enrolment address (e.g. https://cctv.example.com/jftech_cctv/enroll): " eurl
	[ -n "$etok" ] || { read -r -s -p "  Enrolment token (from Odoo settings): " etok; echo; }
	[ -n "$sn" ] || read -r -p "  Camera serial number (from the label): " sn
	[ -n "$eurl" ] && [ -n "$etok" ] && [ -n "$sn" ] || die "enrolment address, token and serial are all required."
	printf '%s\n%s\n%s\n' "$eurl" "$etok" "$sn" | cs 'read -r u; read -r t; read -r n; fw_setenv enroll_url "$u" && fw_setenv enroll_token "$t" && fw_setenv serial "$n"' \
		|| die "could not save the enrolment settings."
	etok=""
	ok "enrolment settings saved (token not shown or logged)"

	say "Step 8 - restart and check the camera joins the WiFi"
	cs 'sync; (sleep 1; reboot) >/dev/null 2>&1 &' >/dev/null 2>&1
	rm -f "$SOCK"
	echo "  Restarting. Unplug the LAN cable now if you want to prove it works on WiFi alone."
	echo "  Waiting up to 4 minutes for the camera to appear on WiFi..."
	local found="" t=0 pre; pre=$(lan_prefix)
	while [ $t -lt 240 ]; do
		sleep 5; t=$((t + 5))
		found=$(python3 -I "$HERE/find_by_mac.py" "$wmac" "$pre" 554)
		[ -n "$found" ] && break
	done
	[ -n "$found" ] || die "the camera did not appear on WiFi. Check the WiFi name and password, and that the router is in range. Run: bash provision_camera.sh --post-only --ip $ip"
	ok "the camera is on WiFi at $found"
	local ver; ver=$(shasum -a 256 "$FW" 2>/dev/null | cut -c1-12)
	printf '%s,%s,%s,%s,%s,%s\n' "$(date '+%F %T')" "${SERIAL:-unknown}" "$wmac" "$found" "$ssid" "${ver:-n/a}" >> "$LOG"
	say "DONE - this camera is ready"
	cat <<EOF
  Camera WiFi address : $found   (WiFi hardware address $wmac)
  It said "welcome" at power-up and "Wi-Fi connected" once the router joined, in Hindi.

  Next, in Odoo (Cofe CCTV > Cameras > New):
    - Camera firmware : OpenIPC firmware
    - Camera IP       : $found
    - Serial number   : ${SERIAL:-(read it from the camera label)}
    - Device Username : root      Device Password: the camera password you set (type it in Odoo yourself)
  In your router: reserve $found for WiFi address $wmac, so the address never changes.
  A record of this camera (no passwords) was added to: $LOG
EOF
}

# ---------------------------------------------------------------- main
FW=$(ls -t "$HERE"/firmware/*.bin 2>/dev/null | head -1)
SERIAL=""
if [ $POST_ONLY = 1 ]; then
	[ -n "$IP" ] || die "--post-only needs --ip <camera address>."
	post_setup "$IP"; exit 0
fi
[ -n "$FW" ] || die "no firmware file found in $HERE/firmware/."

say "Annapurna camera provisioning"
echo "  Firmware   : $(basename "$FW")  ($(($(stat -f%z "$FW") / 1024)) KB, sha256 $(shasum -a 256 "$FW" | cut -c1-16)...)"
echo "  Works for  : hardware $SUPPORTED_HARDWARE (device ID $SUPPORTED_DEVID) only"
echo "  Before you start: the camera is powered, on a LAN cable into the same router as this Mac, and still has its"
echo "  ORIGINAL Cofe firmware. Do one camera at a time."
read -r -p "  Press Enter to begin..." _

say "Step 1 - find the camera"
if [ -z "$IP" ]; then
	echo "  scanning this network for stock cameras..."
	CANDS=$(scan_port 34567)
	[ -n "$CANDS" ] || die "no stock Cofe / Xiongmai camera found on this network (port 34567). Is it plugged in by cable and powered?"
	N=$(echo "$CANDS" | wc -l | tr -d ' ')
	if [ "$N" = 1 ]; then IP="$CANDS"; else
		echo "  several cameras found:"; echo "$CANDS" | nl -w2 -s'  '
		read -r -p "  Which one (number)? " pick; IP=$(echo "$CANDS" | sed -n "${pick}p")
		[ -n "$IP" ] || die "no valid choice."
	fi
fi
ok "camera at $IP"

say "Step 2 - check the model"
INFO=$(identify "$IP")
case "$INFO" in
	OK\|*) ;;
	ERR\|205*)
		warn "the camera refuses the blank password (a password was set, e.g. by the Cofe app)."
		echo "  Factory-reset it: with the camera powered, hold the RESET button about 10 seconds until it restarts."
		echo "  Do NOT open it in the Cofe app afterwards. I will wait for it to restart."
		read -r -p "  Press Enter once you have started the reset... " _
		echo "  waiting for the camera to go offline..."
		t=0; while port_open "$IP" 34567 && [ $t -lt 180 ]; do sleep 2; t=$((t + 2)); done
		echo "  waiting for it to come back (about a minute)..."
		t=0; until port_open "$IP" 34567; do sleep 3; t=$((t + 3)); [ $t -gt 300 ] && die "the camera did not come back."; done
		echo "  letting it finish starting (45 s)..."; sleep 45
		INFO=$(identify "$IP")
		case "$INFO" in OK\|*) ;; *) die "still cannot log in after the reset ($INFO).";; esac;;
	*) die "could not read the camera: $INFO";;
esac
IFS='|' read -r _ SERIAL HW SW WMAC <<<"$INFO"
echo "  serial   : $SERIAL"
echo "  hardware : $HW"
echo "  software : $SW"
if [ "$HW" != "$SUPPORTED_HARDWARE" ] || [[ "$SW" != *".$SUPPORTED_DEVID."* ]]; then
	die "this camera is a different model ($HW). This firmware is only for $SUPPORTED_HARDWARE. Nothing was written."
fi
ok "model matches the firmware"

say "Step 3 - flash (cannot be undone)"
echo "  This replaces the camera's Cofe firmware with the Annapurna OpenIPC firmware."
echo "  Do not unplug the power or the cable until it says it has finished (about 2 minutes)."
read -r -p "  Type FLASH to continue, anything else to stop: " ans
[ "$ans" = "FLASH" ] || die "not confirmed. Nothing was written."
BEFORE=$(scan_port 22)
python3 -I "$HERE/flash_camera.py" "$IP" "$FW" --flash || die "the flash did not complete. Do not power-cycle. Tell Claude the messages above."
echo "  waiting for the new firmware to start..."
NEWIP=""; t=0
while [ $t -lt 300 ]; do
	sleep 5; t=$((t + 5))
	if port_open "$IP" 22 && ! port_open "$IP" 34567; then NEWIP="$IP"; break; fi
	for h in $(scan_port 22); do echo "$BEFORE" | grep -qx "$h" || { ! port_open "$h" 34567 && NEWIP="$h"; }; done
	[ -n "$NEWIP" ] && break
done
[ -n "$NEWIP" ] || die "the camera did not come back as OpenIPC within 5 minutes."
ok "the camera now runs the Annapurna OpenIPC firmware at $NEWIP"
post_setup "$NEWIP"
