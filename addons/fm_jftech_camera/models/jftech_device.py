import base64
import logging

import requests

from odoo import _, api, fields, models
from odoo.exceptions import UserError

from .jftech_client import JFtechAPIError
from .jftech_service import TOKEN_CACHE_SECONDS, get_client

_logger = logging.getLogger(__name__)


class JftechDevice(models.Model):
    _name = 'jftech.device'
    _description = 'JFtech Camera / Device'
    _order = 'name'

    name = fields.Char(required=True)
    device_serial = fields.Char(
        string='Device Serial Number (sn)', required=True, copy=False,
        help="The device's serial number (sn), as shown on the device label or in "
             "the JFtech app. The device must already be bound to your JFtech "
             "application/account before Odoo can fetch a token for it.")
    channel_no = fields.Integer(
        string='Channel', default=0, help="0 = first channel, 1 = second, and so on.")
    model = fields.Char(string='Hardware Version')
    is_online = fields.Boolean(string='Online', readonly=True)
    status = fields.Char(readonly=True)
    live_url = fields.Char(string='Live Stream URL', readonly=True)
    snapshot = fields.Image(string='Snapshot')
    last_sync = fields.Datetime(readonly=True)
    jftech_token = fields.Char(string='Device Token', readonly=True, copy=False)
    jftech_token_fetched_at = fields.Datetime(readonly=True, copy=False)

    _sql_constraints = [
        ('device_serial_channel_uniq', 'unique(device_serial, channel_no)',
         'A device with this serial and channel is already registered.'),
    ]

    def _get_device_token(self, client, force_refresh=False):
        self.ensure_one()
        now = fields.Datetime.now()
        if not force_refresh and self.jftech_token and self.jftech_token_fetched_at:
            elapsed = (now - self.jftech_token_fetched_at).total_seconds()
            if elapsed < TOKEN_CACHE_SECONDS:
                return self.jftech_token
        tokens = client.get_device_tokens([self.device_serial])
        if not tokens:
            raise JFtechAPIError(
                _("Device %s was not returned - check it is bound to this application.")
                % self.device_serial)
        token = tokens[0].get('token')
        if not token:
            raise JFtechAPIError(_("No token returned for device %s.") % self.device_serial)
        self.write({'jftech_token': token, 'jftech_token_fetched_at': now})
        return token

    def action_refresh_info(self):
        client = get_client(self.env)
        for device in self:
            try:
                token = device._get_device_token(client)
                info = client.get_device_info(token)
                system_info = info.get('SystemInfo') or {}
                device.write({
                    'is_online': True,
                    'status': 'online',
                    'model': system_info.get('HardWareVersion') or device.model,
                    'last_sync': fields.Datetime.now(),
                })
            except JFtechAPIError as exc:
                device.write({'is_online': False, 'status': str(exc)})

    def action_refresh_live_url(self):
        client = get_client(self.env)
        for device in self:
            token = device._get_device_token(client)
            url = client.get_live_address(token, channel=device.channel_no)
            device.live_url = url

    def action_open_live(self):
        self.ensure_one()
        if not self.live_url:
            self.action_refresh_live_url()
        if not self.live_url:
            raise UserError(_("No live stream URL was returned for this device."))
        return {
            'type': 'ir.actions.act_url',
            'url': self.live_url,
            'target': 'new',
        }

    def action_refresh_snapshot(self):
        client = get_client(self.env)
        for device in self:
            token = device._get_device_token(client)
            pic_url = client.capture_snapshot(token, channel=device.channel_no)
            if not pic_url:
                continue
            try:
                resp = requests.get(pic_url, timeout=15)
                resp.raise_for_status()
                device.snapshot = base64.b64encode(resp.content)
            except requests.RequestException:
                _logger.exception("Could not download JFtech snapshot for %s", device.device_serial)
                continue
            device.last_sync = fields.Datetime.now()

    def action_subscribe_alarms(self):
        base_url = self.env['ir.config_parameter'].sudo().get_param('web.base.url')
        callback_url = f"{base_url}/jftech/webhook"
        client = get_client(self.env)
        for device in self:
            token = device._get_device_token(client)
            client.subscribe_alarms(token, callback_url)
        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _("JFtech"),
                'message': _("Subscribed to alarms, pushed to %s") % callback_url,
                'type': 'success',
                'sticky': False,
            },
        }

    @api.model
    def action_cron_refresh_all(self):
        devices = self.search([])
        devices.action_refresh_info()
        devices.action_refresh_snapshot()
