# Flashing the spare Cofe camera with OpenIPC (custom build with AltoBeam WiFi driver)

Camera: serial `62f3c6a13119e981`, Goke GK7205V200, 8 MB flash, WiFi chip AltoBeam ATBM6012B (USB).
Stock device ID `000659SB`, hardware `IPC_GK7205V200_G4-WQ-BL_S38`.

## Files (all in ~/openipc-build)
| File | What it is |
|---|---|
| `upgrade/000659SB_OpenIPC_IPC_GK7205V200_G4-WQ-BL_S38.bin` | The upgrade file (7.5 MB). Xiongmai upgrade format, device ID + hardware name set to THIS camera. Contains our kernel + filesystem (with the ATBM6012B WiFi driver) and OpenIPC's boot settings. SHA-256 `63135e28d0a9e0c2b81968a6559bbf8a9ec62c8ab8204d19c03eed7e656bd8bb` |
| `flash_camera.py` | Sends the file to the camera over the network. Check-only by default; writes only with `--flash`. |
| `out/firmware.bin` | The raw firmware image (7.3 MB), used later for OpenIPC's own `sysupgrade`. |

The camera's boot loader (U-Boot) is NOT replaced. Only the kernel, the filesystem and the boot settings are written. That keeps the risk lower than a full flash.

## Before you start (checklist)
1. Camera powered from its normal power adapter (not a weak USB supply). A power cut during the flash can brick it.
2. Camera on the LAN cable into the Cofe router; Mac on COFE_E4B2 (192.168.150.x).
3. Camera was factory-reset and NOT added to the Cofe app (blank admin password).
4. Camera's current address: 192.168.150.100 (DHCP, can change; the Mac finds it by scanning port 34567).
5. Mac awake for the whole flash. Do not switch Wi-Fi during it.

## Steps
1. Check only (already done once, matched):
   `python3 -I ~/openipc-build/flash_camera.py 192.168.150.100 ~/openipc-build/upgrade/000659SB_OpenIPC_IPC_GK7205V200_G4-WQ-BL_S38.bin`
2. Flash (needs your explicit go-ahead; adds `--flash`). Takes about 1-2 minutes. Do not unplug anything.
3. The camera restarts by itself. Wait 2-3 minutes. It asks the router for a NEW address and listens on SSH (22) and the web page (80).
4. Find it: scan 192.168.150.x for open port 22. (The old port 34567 will be closed: that is the sign it is now OpenIPC.)
5. First login over SSH: user `root`. OpenIPC's default password is documented on openipc.org; you type it yourself and change it immediately.
6. Run `firstboot` once (cleans the settings partition), as OpenIPC instructs.
7. Check the picture: open `http://<camera-ip>/`. If there is no video, the image sensor needs to be set: `fw_printenv -n sensor`, then `fw_setenv sensor <name>` (list in `/usr/bin/load_hisilicon`).

## Bring up WiFi (cable stays plugged in as backup)
1. `modprobe atbm6012b_wifi_usb`, then `dmesg | tail -30` and `ls /sys/class/net`. A `wlan0` means the driver found the chip.
2. If no `wlan0`: the WiFi board may need a power pin switched on first (the dmesg lines tell us which). Send me the dmesg text.
3. With `wlan0` present, WiFi name and password are entered on the camera by you (never by me).

## If something goes wrong
- Upgrade rejected at the start (code 512/513/514): nothing was written. Safe. Tell me the code.
- Camera does not come back after 5 minutes: it did not boot. Recovery needs a USB-serial adapter on the 4 gold pads (UART) and OpenIPC's TFTP recovery. Keep the camera powered off until then.
- There is NO backup of the stock firmware (it cannot be read over the network), so returning to the Cofe app firmware is only possible if Cofe/Xiongmai supplies the stock upgrade file for device ID 000659SB. Treat this flash as one-way.

## Known unknowns (cannot be checked until it runs)
- RAM size is assumed 64 MB (`totalmem=64M`, `osmem=32M`), standard for this board family.
- Image sensor auto-detect; WiFi power pin; whether the stock upgrader accepts a file it did not sign (the Coupler project does this on many cameras, but not yet confirmed for 000659SB).
