import hashlib
import itertools
import logging
import threading
import time
import uuid as uuidlib

import requests

from odoo import api, models, _
from odoo.exceptions import UserError

_logger = logging.getLogger(__name__)

REGION_ENDPOINTS = {
    'AS': 'api-as.jftechws.com',
    'AS:CN': 'api-cn.jftechws.com',
    'AS:TH': 'api-as-th.jftechws.com',
    'EU': 'api-eu.jftechws.com',
    'NA': 'api-na.jftechws.com',
    'SA': 'api-sa.jftechws.com',
    'EU:RU': 'api-ru.jftechws.com',
    'OC': 'api-oc.jftechws.com',
    'AF': 'api-af.jftechws.com',
}

_counter = itertools.count(1)
_counter_lock = threading.Lock()
MOVE_CARD = 8  # the docs' example says 2, but the live service accepts 8


def _time_millis():
    """7-digit counter followed by the current time in milliseconds."""
    with _counter_lock:
        n = next(_counter) % 10000000 or 1
    return '%07d%d' % (n, int(time.time() * 1000))


def make_signature(uuid, app_key, app_secret, time_millis, move_card=MOVE_CARD):
    """Signature algorithm from the JFTECH OpenAPI docs (md5 of data + shifted data)."""
    data = (uuid + app_key + app_secret + time_millis).encode('iso-8859-1')
    shifted = bytearray(data)
    n = len(shifted)
    for i in range(n):
        tmp = shifted[i] if (i % move_card) > ((n - i) % move_card) else shifted[n - (i + 1)]
        shifted[i] = shifted[n - (i + 1)]
        shifted[n - (i + 1)] = tmp
    merged = bytearray(n * 2)
    for i in range(n):
        merged[i] = data[i]
        merged[n * 2 - 1 - i] = shifted[i]
    return hashlib.md5(bytes(merged)).hexdigest()


class JftechApi(models.AbstractModel):
    _name = 'jftech.api'
    _description = 'JFTECH Open Platform API client'

    @api.model
    def _credentials(self):
        icp = self.env['ir.config_parameter'].sudo()
        creds = {
            'uuid': icp.get_param('jftech_cctv.uuid') or '',
            'app_key': icp.get_param('jftech_cctv.app_key') or '',
            'app_secret': icp.get_param('jftech_cctv.app_secret') or '',
            'region': icp.get_param('jftech_cctv.region') or 'AS',
            'move_card': int(icp.get_param('jftech_cctv.move_card') or MOVE_CARD),
            'default_username': icp.get_param('jftech_cctv.default_username') or '',
            'default_password': icp.get_param('jftech_cctv.default_password') or '',
        }
        if not (creds['uuid'] and creds['app_key'] and creds['app_secret']):
            raise UserError(_('JFTECH credentials are not configured. Go to CCTV > Configuration > Settings.'))
        return creds

    @api.model
    def _call(self, path, payload):
        """POST a signed request and return the decoded `data` of a code-2000 response."""
        creds = self._credentials()
        endpoint = REGION_ENDPOINTS.get(creds['region'], REGION_ENDPOINTS['AS'])
        tm = _time_millis()
        headers = {
            'Content-Type': 'application/json',
            'uuid': creds['uuid'],
            'appKey': creds['app_key'],
            'timeMillis': tm,
            'signature': make_signature(creds['uuid'], creds['app_key'], creds['app_secret'], tm, creds['move_card']),
            'X-Request-Id': uuidlib.uuid4().hex,
        }
        url = 'https://%s%s' % (endpoint, path)
        try:
            resp = requests.post(url, json=payload, headers=headers, timeout=20)
            body = resp.json()
        except (requests.RequestException, ValueError) as e:
            _logger.warning('JFTECH request to %s failed: %s', path, e)
            raise UserError(_('Could not reach the JFTECH cloud: %s') % e)
        if body.get('code') != 2000:
            _logger.warning('JFTECH %s -> %s', path, body)
            raise UserError(_('JFTECH error %(code)s: %(msg)s', code=body.get('code'), msg=body.get('msg')))
        return body.get('data')

    @api.model
    def list_devices(self):
        """All devices bound to the developer account (paged)."""
        devices, page, limit = [], 1, 100
        while True:
            data = self._call('/gwp/v3/rtc/device/list', {'page': page, 'limit': limit}) or {}
            batch = data.get('deviceList') or []
            devices.extend(batch)
            if len(batch) < limit:
                return devices
            page += 1

    @api.model
    def get_device_tokens(self, serials):
        data = self._call('/gwp/v3/rtc/device/token', {'sns': serials, 'accessToken': ''})
        return {d['sn']: d['token'] for d in (data or [])}

    @api.model
    def device_statuses(self, tokens):
        """{serial: {'online': bool, 'ip': str}} for a list of device tokens, in one request."""
        if not tokens:
            return {}
        data = self._call('/gwp/v3/rtc/device/status', {'deviceTokenList': tokens}) or []
        return {d.get('uuid'): {'online': d.get('status') == 'online', 'ip': d.get('wanIp') or ''} for d in data}

    @api.model
    def get_media_urls(self, device_token, username, password, protocol='hls-ts', channel=0, stream=1):
        payload = {
            'username': username or 'admin',
            'password': password or '',
            'mediaInfos': [{'protocol': protocol, 'channel': channel, 'stream': stream}],
        }
        return self._call('/gwp/v3/rtc/device/getMediaUrls/%s' % device_token, payload) or []
