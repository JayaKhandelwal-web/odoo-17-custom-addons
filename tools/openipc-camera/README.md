# Annapurna OpenIPC camera kit

Everything needed to turn a Xiongmai/Cofe `IPC_GK7205V200_G4-WQ-BL_S38` camera (devid 000659SB) into a camera that
joins WiFi by QR code and appears in Odoo (Cofe CCTV) by itself. Built on [OpenIPC](https://github.com/OpenIPC/firmware).

Firmware images are NOT in git (7.6 MB each). Rebuild them with `build/build3.sh` or keep them in release storage.

| Folder | What it is |
|---|---|
| `camscripts/` | Scripts that end up on the camera. `enroll.sh` (zero-touch enrolment + WireGuard tunnel), `qrwatch.sh` (offline: asks for a WiFi QR code in Hindi, reads it, joins), `wifisync.sh` (WiFi change requested from Odoo, with revert), `announce_watch.sh` (welcome / connected announcements), init scripts `S94audiopin`, `S96announce`, `S97enroll`. |
| `qrsrc/` | `qrwifi.c`: tiny QR decoder (quirc + stb_image, both vendored) that also expands the 4-bit ADPCM prompts (`--adpcm`). `build_qr.sh` cross-compiles it with the OpenIPC toolchain. |
| `audio/` | Hindi female-voice prompts as 4-bit IMA ADPCM (a quarter of the size of PCM; flash is nearly full). `mkprompt.py` makes PCM with macOS `say -v Lekha`, `adpcm.py` encodes it. |
| `provision/` | `provision_camera.sh`: flash a stock camera, set the camera password, WiFi, unique cable MAC, and the enrolment settings. See `README_PROVISIONING.md`. |
| `build/` | `build3.sh` (OpenIPC build in an arm64 container), `mkupgrade2.sh` (wrap the result as a stock-style upgrade file), `xm2oipc.sh`, `firmware-overlay.patch` (changes to tracked OpenIPC files; the new overlay files are the ones in `camscripts/` and `audio/`). |

## Overlay layout (inside the OpenIPC tree `general/overlay/`)
`usr/sbin/{enroll,qrwatch,wifisync,qrwifi}`, `etc/init.d/{S94audiopin,S96announce,S97enroll}`,
`etc/announce/{watch.sh,*.adpcm}`.

## Lessons (read before touching the camera)
- Camera has ~27 MB usable RAM. Uploading a 7.6 MB image to `/tmp` crashes it. Flash with
  `sysupgrade -z -n --url=http://<host>:<port>/openipc.gk7205v200-nor-lite-split.tgz` (streams), with majestic stopped,
  detached (`nohup ... &`). Split-NOR cameras refuse `--kernel/--rootfs`.
- `firmware.bin` must stay under 7616 KB. Speech does not compress: keep prompts ADPCM.
- The OpenIPC build keeps stale overlay files in `output/target`; delete removed files there too.
- dropbear reads keys from `/etc/dropbear/authorized_keys` (`/root/.ssh` is a link to it).
- Never clear the camera password stored in Odoo while the camera still uses it.
- GPIO 47 (I2C0_SCL) and GPIO 3 (PWM0) must never be driven; speaker amp is GPIO 40 (active high).
- The camera WiFi chip is 2.4 GHz only.
- QR codes are read at 60-80 cm; the Odoo screen makes a simple QR with strong error correction for these cameras.

Secrets are never stored here: the enrolment token, the camera's WireGuard key and password, and the admin SSH key
live in Odoo settings / on the camera / on the admin's machine.
