#!/usr/bin/env python3
"""Send a Xiongmai-format upgrade file (.bin) to a camera over the network (DVRIP, port 34567).

Default is CHECK ONLY: logs in, reads the camera identity, compares it with the upgrade file and
prints what would happen. Nothing is written to the camera unless --flash is given.

    python3 flash_camera.py 192.168.150.100 000659SB_OpenIPC_IPC_GK7205V200_G4-WQ-BL_S38.bin
    python3 flash_camera.py 192.168.150.100 <file>.bin --flash

Protocol follows OpenIPC/python-dvr (OPSystemUpgrade, messages 0x5F0 start / 0x5F2 data).
Login uses a blank admin password (the camera must have been factory-reset, not set up in an app).
"""
import json
import socket
import struct
import sys
import zipfile

sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import xm_client as x  # noqa: E402

PORT = 34567
BLOCK = 0x8000


def login(ip):
    s = socket.create_connection((ip, PORT), timeout=8)
    s.settimeout(8)
    s.sendall(x._packet(0, 0, 1000, {'EncryptType': 'MD5', 'LoginType': 'DVRIP-Web',
                                      'PassWord': x.password_hash(''), 'UserName': 'admin'}))
    r = x._read(s)
    if r.get('Ret') != 100:
        raise SystemExit('Login refused (code %s). Factory-reset the camera first; do not add it to the app.' % r.get('Ret'))
    return s, r['SessionID']


def identity(s, sid):
    s.sendall(x._packet(int(sid, 16), 1, 1020, {'Name': 'SystemInfo', 'SessionID': sid}))
    return x._read(s)['SystemInfo']


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    do_flash = '--flash' in sys.argv
    if len(args) != 2:
        raise SystemExit(__doc__)
    ip, path = args

    z = zipfile.ZipFile(path)
    desc = json.loads(z.read('InstallDesc').decode())
    want_hw, want_id = desc['Hardware'], desc['DevID'][:8]

    s, sid = login(ip)
    si = identity(s, sid)
    print('Camera      :', ip, 'serial', si['SerialNo'])
    print('Hardware    :', si['HardWare'], '| file wants:', want_hw)
    print('Software    :', si['SoftWareVersion'], '| file DevID:', want_id)
    ok = si['HardWare'] == want_hw and want_id in si['SoftWareVersion']
    print('Match       :', 'YES' if ok else 'NO  <-- refusing to continue')
    if not ok:
        raise SystemExit(2)
    if not do_flash:
        print('\nCHECK ONLY - nothing was sent. Add --flash to write the firmware.')
        return

    size = len(open(path, 'rb').read())
    session = int(sid, 16)
    print('\nFLASHING %s (%d bytes). Do NOT power off the camera.' % (path, size))
    s.settimeout(120)
    s.sendall(x._packet(session, 2, 0x5F0, {'Name': 'OPSystemUpgrade', 'SessionID': sid,
                                            'OPSystemUpgrade': {'Action': 'Start', 'Type': 'System'}}))
    r = x._read(s)
    print('Start reply :', r)
    if r.get('Ret') not in (100, 515, 511):
        raise SystemExit('Camera did not accept the upgrade start.')

    sent = 0
    block = 0
    s.setblocking(True)
    with open(path, 'rb') as f:
        while True:
            chunk = f.read(BLOCK)
            if not chunk:
                break
            hdr = struct.pack('<BBHIIHHI', 255, 0, 0, session, block, 0, 0x5F2, len(chunk))
            s.sendall(hdr + chunk)
            block += 1
            sent += len(chunk)
            print('\rUploading %5.1f%%' % (sent / size * 100), end='', flush=True)
    print()
    # end-of-file marker: byte 13 of the header set to 1
    s.sendall(struct.pack('<BBHIIBBHI', 255, 0, 0, session, block, 0, 1, 0x5F2, 0))
    print('Upload complete, camera is writing flash...')
    buf = b''
    s.settimeout(180)
    while True:
        try:
            chunk = s.recv(4096)
        except socket.timeout:
            print('No more replies (camera may have restarted).')
            break
        if not chunk:
            print('Connection closed by camera (restarting).')
            break
        buf += chunk
        for code in (512, 513, 514, 515):
            if b'"Ret" : %d' % code in buf or b'"Ret":%d' % code in buf:
                print('Camera reply code', code, '(515 = upgrade successful; 512-514 = failed)')
                return
    print('Finished. Wait ~2 minutes, then look for the camera on the network (DHCP address will differ).')


if __name__ == '__main__':
    main()
