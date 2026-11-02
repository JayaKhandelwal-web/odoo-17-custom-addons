"""Minimal client for the Cofe / XMEye camera control protocol (TCP port 34567).

Only what discovery needs: log in and read the camera's system info (serial number, model, MAC).
"""
import hashlib
import json
import socket
import string
import struct

CONTROL_PORT = 34567
_CHARS = string.digits + string.ascii_uppercase + string.ascii_lowercase


def password_hash(password):
    """The camera's own 8 character hash of a password ('' -> 'tlJwpbo6')."""
    digest = hashlib.md5((password or '').encode()).digest()
    return ''.join(_CHARS[(digest[2 * i] + digest[2 * i + 1]) % 62] for i in range(8))


def _packet(session, seq, msg_id, body):
    payload = json.dumps(body).encode() + b'\x0a\x00'
    return struct.pack('<BBBBIIBBHI', 0xff, 0, 0, 0, session, seq, 0, 0, msg_id, len(payload)) + payload


def _read(sock):
    head = b''
    while len(head) < 20:
        chunk = sock.recv(20 - len(head))
        if not chunk:
            raise OSError('connection closed')
        head += chunk
    size = struct.unpack('<I', head[16:20])[0]
    data = b''
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk:
            raise OSError('connection closed')
        data += chunk
    return json.loads(data.rstrip(b'\x00\n').decode(errors='ignore'))


def port_open(ip, timeout=0.6):
    try:
        with socket.create_connection((ip, CONTROL_PORT), timeout=timeout):
            return True
    except OSError:
        return False


def read_info(ip, username='admin', password='', timeout=4):
    """Return {'serial', 'model', 'mac'} of the camera at `ip`, or raise PermissionError / OSError / ValueError."""
    with socket.create_connection((ip, CONTROL_PORT), timeout=timeout) as sock:
        sock.settimeout(timeout)
        sock.sendall(_packet(0, 0, 1000, {'EncryptType': 'MD5', 'LoginType': 'DVRIP-Web',
                                          'PassWord': password_hash(password), 'UserName': username}))
        login = _read(sock)
        if login.get('Ret') != 100:
            raise PermissionError('login refused (code %s)' % login.get('Ret'))
        sid = login['SessionID']
        session = int(sid, 16)
        sock.sendall(_packet(session, 1, 1020, {'Name': 'SystemInfo', 'SessionID': sid}))
        info = _read(sock).get('SystemInfo') or {}
        serial = info.get('SerialNo')
        if not serial:
            raise ValueError('no serial number in the reply')
        mac = ''
        try:
            sock.sendall(_packet(session, 2, 1042, {'Name': 'NetWork.NetCommon', 'SessionID': sid}))
            mac = (_read(sock).get('NetWork.NetCommon') or {}).get('MAC') or ''
        except (OSError, ValueError):
            pass
        return {'serial': serial, 'model': info.get('DeviceModel') or '', 'mac': mac.upper()}
