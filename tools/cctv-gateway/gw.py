#!/usr/bin/env python3
"""CCTV gateway: the WireGuard end that cameras call, plus a small token-protected management API.

  * creates the wg0 interface (10.10.0.1/24) with a server key kept in /data
  * keeps the list of cameras (peers) in /data/peers.json and restores them at start
  * API (header X-Token = the recorder token, same secret Odoo already has):
      GET  /health                      -> {"ok": true}
      GET  /server                      -> {"pubkey": ..., "port": ..., "server_ip": ...}
      GET  /peers                       -> every camera with its last handshake and traffic
      POST /peers {"pubkey", "ip"?, "name"?}  -> add a camera (the next free address if "ip" is omitted)
      DELETE /peers/<url-encoded pubkey>
      GET  /probe?host=10.10.0.x&port=554     -> {"up": true|false}  (only tunnel addresses are allowed)
      POST /camera/hello {"password"}    -> NO token: the caller is identified by its tunnel address (WireGuard
                                           guarantees a camera can only send from its own address); the password the
                                           camera made for itself is passed on to Odoo
      POST /camera/poll, /camera/wifi_result -> NO token, tunnel address only: a camera asks Odoo whether it has
                                           work (a WiFi change) and reports how it went
Cameras can only reach this gateway (camera-to-camera traffic is dropped).
"""
import hmac
import ipaddress
import json
import os
import re
import socket
import subprocess
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

TOKEN = os.environ.get('GW_TOKEN') or os.environ['RECORDER_TOKEN']
DATA = os.environ.get('GW_DATA', '/data')
NET = ipaddress.ip_network(os.environ.get('GW_SUBNET', '10.10.0.0/24'))
SERVER_IP = os.environ.get('GW_SERVER_IP', '10.10.0.1')
WG_PORT = int(os.environ.get('GW_WG_PORT', '51820'))
API_PORT = int(os.environ.get('GW_API_PORT', '8091'))
FIRST_HOST = int(os.environ.get('GW_FIRST_HOST', '10'))          # cameras get 10.10.0.10, .11, ...
KEY_RE = re.compile(r'^[A-Za-z0-9+/]{43}=$')
PEERS_FILE = os.path.join(DATA, 'peers.json')
ODOO_URL = os.environ.get('ODOO_URL', 'http://web:8069').rstrip('/')


def sh(*args, input=None, check=True):
    r = subprocess.run(args, input=input, capture_output=True, text=True)
    if check and r.returncode:
        raise RuntimeError('%s failed: %s' % (' '.join(args[:3]), r.stderr.strip()))
    return r


def load_peers():
    try:
        return json.load(open(PEERS_FILE))
    except (OSError, ValueError):
        return {}


def save_peers(peers):
    tmp = PEERS_FILE + '.tmp'
    json.dump(peers, open(tmp, 'w'), indent=1)
    os.replace(tmp, PEERS_FILE)


def server_keys():
    path = os.path.join(DATA, 'server.key')
    if not os.path.exists(path):
        old = os.umask(0o077)
        open(path, 'w').write(sh('wg', 'genkey').stdout.strip() + '\n')
        os.umask(old)
    priv = open(path).read().strip()
    return path, sh('wg', 'pubkey', input=priv).stdout.strip()


def apply_peer(pubkey, ip):
    sh('wg', 'set', 'wg0', 'peer', pubkey, 'allowed-ips', '%s/32' % ip)


def setup_interface():
    os.makedirs(DATA, exist_ok=True)
    keyfile, pub = server_keys()
    if sh('ip', 'link', 'show', 'wg0', check=False).returncode:
        sh('ip', 'link', 'add', 'dev', 'wg0', 'type', 'wireguard')
        sh('ip', 'address', 'add', '%s/%d' % (SERVER_IP, NET.prefixlen), 'dev', 'wg0')
    sh('wg', 'set', 'wg0', 'private-key', keyfile, 'listen-port', str(WG_PORT))
    sh('ip', 'link', 'set', 'up', 'dev', 'wg0')
    # cameras may talk to the gateway, never to each other or through it
    sh('iptables', '-C', 'FORWARD', '-i', 'wg0', '-j', 'DROP', check=False)
    if sh('iptables', '-C', 'FORWARD', '-i', 'wg0', '-j', 'DROP', check=False).returncode:
        sh('iptables', '-A', 'FORWARD', '-i', 'wg0', '-j', 'DROP')
    for pubkey, p in load_peers().items():
        apply_peer(pubkey, p['ip'])
    print('wg0 up: %s/%d, port %d, %d camera(s) restored, server key %s' % (SERVER_IP, NET.prefixlen, WG_PORT, len(load_peers()), pub), flush=True)
    return pub


def next_free_ip(peers):
    used = {p['ip'] for p in peers.values()} | {SERVER_IP}
    for host in NET.hosts():
        if int(str(host).split('.')[-1]) >= FIRST_HOST and str(host) not in used:
            return str(host)
    raise RuntimeError('no free tunnel address left')


def peer_status():
    out = sh('wg', 'show', 'wg0', 'dump').stdout.strip().splitlines()[1:]
    known, now, rows = load_peers(), int(time.time()), []
    for line in out:
        f = line.split('\t')
        pub, endpoint, allowed, hs, rx, tx = f[0], f[2], f[3], int(f[4] or 0), int(f[5] or 0), int(f[6] or 0)
        meta = known.get(pub, {})
        rows.append({'pubkey': pub, 'ip': allowed.split('/')[0], 'name': meta.get('name', ''),
                     'endpoint': endpoint if endpoint != '(none)' else '',
                     'handshake_age': (now - hs) if hs else None, 'connected': bool(hs) and now - hs < 180,
                     'rx_bytes': rx, 'tx_bytes': tx})
    return rows


class Handler(BaseHTTPRequestHandler):
    server_version = 'cctv-gw'

    def log_message(self, fmt, *args):
        pass

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authed(self):
        return hmac.compare_digest(self.headers.get('X-Token', ''), TOKEN)

    def do_GET(self):
        u = urlparse(self.path)
        try:
            if u.path == '/health':
                return self.reply(200, {'ok': True})
            if not self.authed():
                return self.reply(403, {'error': 'forbidden'})
            if u.path == '/server':
                return self.reply(200, {'pubkey': PUB, 'port': WG_PORT, 'server_ip': SERVER_IP, 'subnet': str(NET)})
            if u.path == '/peers':
                return self.reply(200, {'peers': peer_status()})
            if u.path == '/probe':
                q = parse_qs(u.query)
                host, port = q.get('host', [''])[0], int(q.get('port', ['0'])[0])
                if ipaddress.ip_address(host) not in NET or not 1 <= port <= 65535:
                    return self.reply(400, {'error': 'only tunnel addresses'})
                try:
                    socket.create_connection((host, port), timeout=2).close()
                    return self.reply(200, {'up': True})
                except OSError:
                    return self.reply(200, {'up': False})
            return self.reply(404, {'error': 'not found'})
        except Exception as e:                     # never take the API down
            return self.reply(500, {'error': str(e)})

    def do_POST(self):
        p = urlparse(self.path).path
        if p == '/camera/hello':
            return self.camera_hello()
        if p in ('/camera/poll', '/camera/wifi_result'):
            return self.camera_relay('/jftech_cctv/rec/camera_' + p.rsplit('/', 1)[1])
        if not self.authed():
            return self.reply(403, {'error': 'forbidden'})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0)) or 0) or b'{}')
            if urlparse(self.path).path != '/peers':
                return self.reply(404, {'error': 'not found'})
            pub = str(body.get('pubkey', ''))
            if not KEY_RE.match(pub):
                return self.reply(400, {'error': 'bad public key'})
            peers = load_peers()
            if pub in peers:                       # already known: same answer again (enrolment can be repeated safely)
                return self.reply(200, {'ip': peers[pub]['ip'], 'existing': True})
            ip = body.get('ip') or next_free_ip(peers)
            if ipaddress.ip_address(ip) not in NET or ip == SERVER_IP or any(p['ip'] == ip for p in peers.values()):
                return self.reply(409, {'error': 'address not available'})
            apply_peer(pub, ip)
            peers[pub] = {'ip': ip, 'name': str(body.get('name', ''))[:80], 'created': int(time.time())}
            save_peers(peers)
            return self.reply(200, {'ip': ip, 'existing': False})
        except Exception as e:
            return self.reply(500, {'error': str(e)})

    def camera_hello(self):
        """A camera tells Odoo the password it just made for itself. Trusted only when the packet came through
        the tunnel from an address that belongs to an enrolled camera."""
        try:
            src = self.client_address[0]
            if not any(p['ip'] == src for p in load_peers().values()):
                return self.reply(403, {'error': 'not an enrolled camera address'})
            body = json.loads(self.rfile.read(min(int(self.headers.get('Content-Length', 0) or 0), 2048)) or b'{}')
            password = str(body.get('password', ''))
            if not 12 <= len(password) <= 128:
                return self.reply(400, {'error': 'bad password length'})
            payload = json.dumps({'jsonrpc': '2.0', 'method': 'call',
                                  'params': {'token': TOKEN, 'ip': src, 'password': password}}).encode()
            req = urllib.request.Request(ODOO_URL + '/jftech_cctv/rec/camera_secret', data=payload,
                                         headers={'Content-Type': 'application/json', 'User-Agent': 'Cofe-CCTV-Gateway/1.0'})
            with urllib.request.urlopen(req, timeout=10) as r:
                res = json.load(r).get('result') or {}
            if not res.get('ok'):
                return self.reply(502, {'error': 'Odoo refused: %s' % res.get('error', 'unknown')})
            return self.reply(200, {'ok': True})
        except Exception as e:
            return self.reply(500, {'error': str(e)})

    def camera_relay(self, odoo_path):
        """Camera-to-Odoo calls that carry no secret of their own (ask for work, report a result). Same trust as
        /camera/hello: the caller is identified by its tunnel address. Odoo gets the address, never a camera claim."""
        try:
            src = self.client_address[0]
            if not any(p['ip'] == src for p in load_peers().values()):
                return self.reply(403, {'error': 'not an enrolled camera address'})
            body = json.loads(self.rfile.read(min(int(self.headers.get('Content-Length', 0) or 0), 4096)) or b'{}')
            body = {k: v for k, v in body.items() if k in ('ok', 'message', 'job')}   # only what the calls need
            payload = json.dumps({'jsonrpc': '2.0', 'method': 'call',
                                  'params': dict(body, token=TOKEN, ip=src)}).encode()
            req = urllib.request.Request(ODOO_URL + odoo_path, data=payload,
                                         headers={'Content-Type': 'application/json', 'User-Agent': 'Cofe-CCTV-Gateway/1.0'})
            with urllib.request.urlopen(req, timeout=10) as r:
                res = json.load(r).get('result') or {}
            return self.reply(200, res)
        except Exception as e:
            return self.reply(500, {'error': str(e)})

    def do_DELETE(self):
        if not self.authed():
            return self.reply(403, {'error': 'forbidden'})
        try:
            parts = urlparse(self.path).path.strip('/').split('/', 1)
            pub = unquote(parts[1]) if len(parts) == 2 and parts[0] == 'peers' else ''
            peers = load_peers()
            if pub not in peers:
                return self.reply(404, {'error': 'unknown camera'})
            sh('wg', 'set', 'wg0', 'peer', pub, 'remove')
            peers.pop(pub)
            save_peers(peers)
            return self.reply(200, {'removed': True})
        except Exception as e:
            return self.reply(500, {'error': str(e)})


if __name__ == '__main__':
    PUB = setup_interface()
    ThreadingHTTPServer(('0.0.0.0', API_PORT), Handler).serve_forever()
