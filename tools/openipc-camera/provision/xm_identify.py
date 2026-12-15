#!/usr/bin/env python3
"""Read a stock Cofe / Xiongmai camera's identity with the blank admin password (read only).
Prints one line:  OK|serial|hardware|software_version|wired_mac   or   ERR|code|text
"""
import os, socket, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import xm_client as x

def main():
    ip = sys.argv[1]
    try:
        s = socket.create_connection((ip, 34567), timeout=6); s.settimeout(6)
    except OSError as e:
        print('ERR|0|cannot connect to the camera control port (%s)' % e); return
    s.sendall(x._packet(0, 0, 1000, {'EncryptType': 'MD5', 'LoginType': 'DVRIP-Web',
                                      'PassWord': x.password_hash(''), 'UserName': 'admin'}))
    r = x._read(s)
    if r.get('Ret') != 100:
        print('ERR|%s|login refused' % r.get('Ret')); return
    sid = r['SessionID']
    s.sendall(x._packet(int(sid, 16), 1, 1020, {'Name': 'SystemInfo', 'SessionID': sid}))
    si = x._read(s)['SystemInfo']
    mac = ''
    try:
        s.sendall(x._packet(int(sid, 16), 2, 1042, {'Name': 'NetWork.NetCommon', 'SessionID': sid}))
        mac = (x._read(s).get('NetWork.NetCommon') or {}).get('MAC') or ''
    except Exception:
        pass
    print('OK|%s|%s|%s|%s' % (si.get('SerialNo', ''), si.get('HardWare', ''), si.get('SoftWareVersion', ''), mac.lower()))

main()
