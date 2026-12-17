import base64
import json
import logging
import secrets
import string
import time

import requests

from odoo import api, models, _
from odoo.exceptions import AccessError, UserError

_logger = logging.getLogger(__name__)

PAIRING_URL = 'https://pairing.xmcsrv.net/api/query'
SN_KEYS = ('sn', 'SN', 'Sn', 'serial', 'serialNo', 'SerialNo', 'uuid', 'deviceId', 'DeviceId')
USER_KEYS = ('username', 'Username', 'user', 'User', 'DefaultUser', 'loginName')
PWD_KEYS = ('password', 'Password', 'pwd', 'Pwd', 'DefaultPwd', 'loginPwd')


def _find(obj, keys):
    """First value found for any of `keys` anywhere in a nested JSON structure."""
    if isinstance(obj, dict):
        for k in keys:
            if obj.get(k) not in (None, ''):
                return obj[k]
        for v in obj.values():
            hit = _find(v, keys)
            if hit not in (None, ''):
                return hit
    elif isinstance(obj, list):
        for v in obj:
            hit = _find(v, keys)
            if hit not in (None, ''):
                return hit
    return None


class JftechPairing(models.AbstractModel):
    _name = 'jftech.pairing'
    _description = 'Camera WiFi pairing by QR code'

    @api.model
    def _check_manager(self):
        if not self.env.user.has_group('jftech_cctv.group_jftech_cctv_manager'):
            raise AccessError(_('Only CCTV managers can connect cameras.'))

    @api.model
    def build_payload(self, ssid, password, code, security=1, stock=True):
        """QR text. Stock (original-firmware) cameras need JFTECH's SDK format: S, P, E, M, I and B lines.
        Our OpenIPC cameras only need S, P and B, and a shorter text makes a simpler QR with bigger
        squares, which the camera can read from further away and in worse light."""
        if not stock:
            return 'S:%s\nP:%s\nB:%s\n' % (ssid, password, code)
        return 'S:%s\nP:%s\nE:%s\nM:020000000000\nI:0\nB:%s\n' % (ssid, password, security, code)

    # -- pairing codes for our own cameras: the one-time code inside the QR proves someone at an Odoo screen
    #    started this, so the camera that comes back with it is approved at once (no "Approve" click).
    PAIR_KEY = 'jftech_cctv.pairings'
    PAIR_TTL = 3600

    @api.model
    def _pair_load(self):
        raw = self.env['ir.config_parameter'].sudo().get_param(self.PAIR_KEY) or '{}'
        try:
            data = json.loads(raw)
        except ValueError:
            data = {}
        now = time.time()
        return {k: v for k, v in data.items() if now - v.get('t', 0) < self.PAIR_TTL}

    @api.model
    def _pair_save(self, data):
        self.env['ir.config_parameter'].sudo().set_param(self.PAIR_KEY, json.dumps(data))

    @api.model
    def pair_register(self, code, name):
        data = self._pair_load()
        data[code] = {'t': time.time(), 'name': (name or '')[:60], 'cam': 0}
        self._pair_save(data)

    @api.model
    def pair_valid(self, code):
        """True for a live, still unused code."""
        item = self._pair_load().get(code or '')
        return bool(item) and not item.get('cam')

    @api.model
    def pair_claim(self, code, cam):
        """Mark the code used by this camera; returns the name typed on the Odoo screen (may be empty)."""
        data = self._pair_load()
        item = data.get(code)
        if not item:
            return ''
        item['cam'] = cam.id
        self._pair_save(data)
        return item.get('name') or ''

    @api.model
    def connect_start(self, ssid, password, stock=False, name=None):
        self._check_manager()
        ssid = (ssid or '').strip()
        if not ssid:
            raise UserError(_('Enter the WiFi name.'))
        code = ''.join(secrets.choice(string.ascii_letters + string.digits) for _ in range(10 if stock else 6))
        payload = self.build_payload(ssid, password or '', code, stock=stock)
        if not stock:
            self.pair_register(code, name)
        _logger.info('JFTECH pairing started with code %s', code)
        # our own cameras get the strongest error correction (H): the camera's wide lens blurs and bends the picture
        png = self.env['ir.actions.report'].barcode('QR', payload, width=420, height=420, quiet=1,
                                                    barLevel='L' if stock else 'H')
        return {'code': code, 'started': int(time.time()),
                'qr': 'data:image/png;base64,' + base64.b64encode(png).decode()}

    @api.model
    def list_cameras(self):
        self._check_manager()
        self.env['jftech.camera'].sudo().refresh_statuses()
        return [{'id': c.id, 'name': c.name, 'serial': c.serial_number, 'online': c.online_status == 'online'}
                for c in self.env['jftech.camera'].sudo().search([])]

    @api.model
    def check_camera_online(self, camera_id):
        """Is this (already registered) camera reachable? Local cameras are asked directly, cloud cameras via JFTECH."""
        self._check_manager()
        cam = self.env['jftech.camera'].sudo().browse(int(camera_id)).exists()
        if not cam:
            raise UserError(_('Camera not found.'))
        if cam.connection == 'local':
            # direct camera: ask the camera itself, no cloud involved
            if not cam._local_is_up():
                return {'status': 'waiting'}
            cam.refresh_statuses()
            return {'status': 'done', 'serial': cam.serial_number, 'camera_id': cam.id, 'name': cam.name}
        try:
            info = self.env['jftech.api'].device_statuses([cam._get_token()]).get(cam.serial_number) or {}
        except UserError as e:
            return {'status': 'error', 'message': str(e.args[0])}
        if not info.get('online'):
            return {'status': 'waiting'}
        cam.refresh_statuses()
        return {'status': 'done', 'serial': cam.serial_number, 'camera_id': cam.id, 'name': cam.name}

    @api.model
    def watch_cameras(self, baseline=None):
        """Which registered cameras are online? With a baseline (ids online when the QR was shown),
        returns the first camera that is online now but was not before."""
        self._check_manager()
        self.env['jftech.camera'].sudo().refresh_statuses()
        online = self.env['jftech.camera'].sudo().search([('online_status', '=', 'online')])
        ids = online.ids
        if baseline is None:
            return {'status': 'baseline', 'online_ids': ids}
        new = online.filtered(lambda c: c.id not in baseline)
        if new:
            cam = new[0]
            return {'status': 'done', 'serial': cam.serial_number, 'camera_id': cam.id, 'name': cam.name}
        return {'status': 'waiting', 'online_ids': ids}

    @api.model
    def connect_check(self, code, name=None, started=None):
        """Ask the pairing server whether the camera has joined; if so bind it and create it in Odoo."""
        self._check_manager()
        item = self._pair_load().get(code or '')
        if item:        # one of our own cameras: it reports itself through its enrolment
            cam = self.env['jftech.camera'].sudo().browse(item.get('cam') or 0).exists()
            if cam:
                return {'status': 'done', 'serial': cam.serial_number, 'camera_id': cam.id, 'name': cam.name}
            return {'status': 'waiting'}
        try:
            r = requests.get(PAIRING_URL, params={'B': code, 'T': int(started or time.time())}, timeout=20)
            data = r.json()
        except (requests.RequestException, ValueError) as e:
            return {'status': 'waiting', 'note': 'pairing server not reachable: %s' % e}
        if data.get('ret') == 408:
            return {'status': 'waiting'}
        if data.get('ret') == -200:
            return {'status': 'error', 'message': 'This QR code has expired. Generate a new one.'}
        _logger.info('JFTECH pairing reply for %s: %s', code, str(data)[:600])
        sn = _find(data, SN_KEYS)
        if not sn:
            return {'status': 'unknown', 'raw': str(data)[:600]}
        user = _find(data, USER_KEYS) or 'admin'
        pwd = _find(data, PWD_KEYS) or ''
        return self._bind_and_create(sn, user, pwd, name)

    @api.model
    def _bind_and_create(self, sn, user, pwd, name=None):
        sn = (sn or '').strip()
        try:
            self.env['jftech.api']._call('/gwp/v3/rtc/device/bind',
                                         {'sn': sn, 'username': user or 'admin', 'password': pwd or '', 'type': 'IPC'})
        except UserError as e:
            if '29001' not in str(e.args[0]):   # 29001 DEV_ALREADY = already bound to this same account: fine
                return {'status': 'bind_failed', 'serial': sn, 'message': str(e.args[0])}
        Cam = self.env['jftech.camera'].sudo().with_context(active_test=False)
        cam = Cam.search([('serial_number', '=', sn)], limit=1)
        vals = {'device_username': user or 'admin', 'device_password': pwd or '', 'active': True}
        if name:
            vals['name'] = name
        if cam:
            cam.write(vals)
        else:
            cam = Cam.create(dict(vals, serial_number=sn, name=name or _('Camera %s') % sn[-6:].upper(),
                                  protocol='flv', stream='0', live_stream='0'))
        return {'status': 'done', 'serial': sn, 'camera_id': cam.id, 'name': cam.name}

    @api.model
    def bind_serial(self, sn, name=None, user=None, pwd=None):
        """Fallback when the camera joined WiFi but the pairing server did not report its serial number."""
        self._check_manager()
        if not (sn or '').strip():
            raise UserError(_('Enter the serial number from the camera label.'))
        return self._bind_and_create(sn, user, pwd, name)
