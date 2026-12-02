# Provisioning a camera (Annapurna OpenIPC firmware)

Turns ONE Cofe / Xiongmai camera of model `IPC_GK7205V200_G4-WQ-BL_S38` (device ID `000659SB`) into a camera that
runs our firmware: WiFi, Hindi announcements (welcome at power-up, "Wi-Fi connected" once), speaker, microphone.

## You need
- A Mac on the same router as the camera, camera powered, connected by **LAN cable** (for setup only).
- The camera still has its **original Cofe firmware**.
- Do **one camera at a time** on the cable.
- The camera password you want to use, and the WiFi name and password for that camera.

## Run it
```bash
bash /Users/naman/openipc-build/provision/provision_camera.sh
```
(If the camera's address is known: `... provision_camera.sh --ip 192.168.1.20`.)

## What happens, and what you do
| Step | What it does | You |
|---|---|---|
| 1 Find | Scans your network for a stock camera. | nothing |
| 2 Model check | Reads serial, hardware name, version. **Refuses any other model; nothing is written.** If the camera refuses the blank password (it was opened in the Cofe app), it tells you to factory-reset it and waits. | Hold RESET about 10 s if asked. Do not open it in the Cofe app afterwards. |
| 3 Flash | Writes the firmware (about 2 minutes). **Cannot be undone.** | Type `FLASH` to confirm. Do not unplug anything. |
| 4 Password | The new firmware asks for a camera password on its web page. | Open the address it shows, set the password. |
| 5 Login | Opens one secure login to the camera. | Type the camera password. |
| 6 WiFi | Saves the WiFi name and password on the camera only (never logged). | Type the WiFi name and password (twice). |
| 7 Unique address | Gives the camera its own cable address so several cameras never clash. | nothing |
| 8 Test | Restarts the camera and waits for it to appear on WiFi. | Listen: Hindi welcome, then "Wi-Fi connected" once. Unplug the cable if you want to prove WiFi-only. |

At the end it prints the camera's WiFi address and exactly what to enter in Odoo, and adds a line (no passwords)
to `logs/provisioned.csv`.

## After provisioning, in Odoo (Cofe CCTV > Cameras > New)
- Camera firmware: **OpenIPC firmware**
- Camera IP: the WiFi address printed at the end; Serial number: as printed
- Device Username: `root`; Device Password: the camera password (type it in Odoo yourself)
- In your router, reserve that address for the camera's WiFi hardware address, so it never changes.

## Camera already on OpenIPC, only needs WiFi set up
```bash
bash /Users/naman/openipc-build/provision/provision_camera.sh --post-only --ip <camera address>
```

## If something goes wrong
- **"no stock camera found"**: check power and the LAN cable, and that the Mac is on the same router.
- **"different model"**: that camera is not `IPC_GK7205V200_G4-WQ-BL_S38`. Do not force it. Ask Claude to check the model first.
- **Flash did not complete**: do not power-cycle. Copy the messages and ask Claude.
- **Did not appear on WiFi**: wrong WiFi name/password, or the router is out of range. Re-run with `--post-only`.
- A camera that never boots after a failed flash needs a USB-serial adapter on its 4 gold pads (not needed so far).

## Files in this folder
- `provision_camera.sh`: the script. `xm_identify.py`, `flash_camera.py`, `xm_client.py`, `find_by_mac.py`: helpers.
- `firmware/`: the firmware file (the newest `.bin` here is used). `logs/provisioned.csv`: record of cameras done.
