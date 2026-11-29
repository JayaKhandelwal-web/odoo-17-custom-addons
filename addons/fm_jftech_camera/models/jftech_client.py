import hashlib
import logging
import random
import time

import requests

_logger = logging.getLogger(__name__)

# Paths confirmed against the JFtech (Zhejiang JAIFY) OpenAPI v3 developer
# documentation (docs.jftech.com, "Platform Docking Guide" / "OpenAPI
# Documentation").
TOKEN_PATH = '/gwp/v3/rtc/device/token'
LIVESTREAM_PATH_TMPL = '/gwp/v3/rtc/device/livestream/{token}'
CAPTURE_PATH_TMPL = '/gwp/v3/rtc/device/capture/{token}'
GETINFO_PATH_TMPL = '/gwp/v3/rtc/device/getinfo/{token}'
SUBSCRIBE_PATH_TMPL = '/gwp/v3/rtc/device/subscribeMessage/{token}'


class JFtechAPIError(Exception):
    """Raised when the JFtech API cannot be reached or returns an
    unexpected/error response."""


def _get_time_millis():
    """7-digit counter + 13-digit epoch milliseconds, per JFtech's
    Timestamp Algorithm doc. A random counter is used instead of a
    persistent sequential one so this stays correct across multiple Odoo
    worker processes."""
    counter = random.randint(1, 9999999)
    millis = int(time.time() * 1000)
    return f"{counter:07d}{millis}"


def _shift_bytes(data, move_card):
    b = bytearray(data)
    n = len(b)
    for i in range(n):
        if (i % move_card) > ((n - i) % move_card):
            temp = b[i]
        else:
            temp = b[n - (i + 1)]
        b[i] = b[n - (i + 1)]
        b[n - (i + 1)] = temp
    return bytes(b)


def _merge_bytes(original, shifted):
    n = len(original)
    n2 = n * 2
    merged = bytearray(n2)
    for i in range(n):
        merged[i] = original[i]
        merged[n2 - 1 - i] = shifted[i]
    return bytes(merged)


def get_signature(uuid, app_key, app_secret, time_millis, move_card):
    """JFtech's documented Signature Algorithm: concatenate -> byte-shift
    -> merge -> MD5. Ported line-for-line from the Java/JS reference code
    on the JFtech developer docs (Algorithm Reference > Signature
    Algorithm).

    NOTE: that same doc page also publishes a worked example (fixed
    uuid/appKey/appSecret/timeMillis/moveCard -> expected signature) which
    this port does NOT reproduce bit-for-bit, even though it was verified
    self-consistent against the documented code and a hand trace. That
    page's prose walkthrough (steps 1-5) also contains a string that
    doesn't match its own appSecret, suggesting the worked example itself
    has a documentation error rather than the code being wrong - but this
    has not been confirmed against the real API. Validate with the "Debug"
    tool on docs.jftech.com (after creating an Application) before relying
    on this in production, and fix this function if it turns out wrong.
    """
    encrypt_str = f"{uuid}{app_key}{app_secret}{time_millis}"
    original = encrypt_str.encode('latin-1')
    shifted = _shift_bytes(original, move_card)
    merged = _merge_bytes(original, shifted)
    return hashlib.md5(merged).hexdigest()


class JFtechClient:
    """HTTP client for the JFtech (Zhejiang JAIFY) OpenAPI v3."""

    def __init__(self, base_url, uuid, app_key, app_secret, move_card, timeout=15):
        self.base_url = (base_url or '').rstrip('/')
        self.uuid = uuid
        self.app_key = app_key
        self.app_secret = app_secret
        self.move_card = move_card or 0
        self.timeout = timeout

    def _headers(self):
        if not (self.uuid and self.app_key and self.app_secret and self.move_card):
            raise JFtechAPIError("uuid / AppKey / AppSecret / moveCard are not fully configured.")
        time_millis = _get_time_millis()
        signature = get_signature(self.uuid, self.app_key, self.app_secret, time_millis, self.move_card)
        return {
            'Content-Type': 'application/json',
            'uuid': self.uuid,
            'appKey': self.app_key,
            'timeMillis': time_millis,
            'signature': signature,
        }

    def _post(self, path, body):
        if not self.base_url:
            raise JFtechAPIError("JFtech API region is not configured.")
        url = f"{self.base_url}{path}"
        try:
            resp = requests.post(url, json=body, headers=self._headers(), timeout=self.timeout)
        except requests.RequestException as exc:
            raise JFtechAPIError(f"Could not reach {url}: {exc}") from exc
        try:
            payload = resp.json()
        except ValueError:
            raise JFtechAPIError(
                f"{url} did not return JSON (HTTP {resp.status_code}): {resp.text[:300]}")
        if payload.get('code') not in (2000, '2000'):
            raise JFtechAPIError(f"{url} returned an error: {payload}")
        return payload

    def get_device_tokens(self, sns):
        """Returns [{'sn': ..., 'token': ...}, ...] for the given device
        serials. A serial not bound to this application/user is silently
        left out of the result (per JFtech's documented behaviour)."""
        payload = self._post(TOKEN_PATH, {'sns': list(sns), 'accessToken': ''})
        return payload.get('data') or []

    def get_live_address(self, device_token, channel=0, stream='1', protocol='hls-ts'):
        path = LIVESTREAM_PATH_TMPL.format(token=device_token)
        body = {'channel': str(channel), 'stream': stream, 'protocol': protocol}
        payload = self._post(path, body)
        data = payload.get('data') or {}
        return data.get('url') or data.get('Url')

    def capture_snapshot(self, device_token, channel=0, pic_type=0):
        path = CAPTURE_PATH_TMPL.format(token=device_token)
        body = {'Name': 'OPSNAP', 'OPSNAP': {'Channel': channel, 'PicType': pic_type}}
        payload = self._post(path, body)
        data = payload.get('data') or {}
        return data.get('image')

    def get_device_info(self, device_token):
        path = GETINFO_PATH_TMPL.format(token=device_token)
        payload = self._post(path, {'Name': 'SystemInfo'})
        return payload.get('data') or {}

    def subscribe_alarms(self, device_token, callback_url):
        path = SUBSCRIBE_PATH_TMPL.format(token=device_token)
        return self._post(path, {'callbackUrl': callback_url})
