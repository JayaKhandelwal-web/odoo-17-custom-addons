import base64
import logging
from datetime import datetime

import requests

from odoo import api, fields, models

_logger = logging.getLogger(__name__)


class JftechEvent(models.Model):
    _name = 'jftech.event'
    _description = 'JFtech Alarm Event'
    _order = 'event_time desc'

    device_id = fields.Many2one('jftech.device', string='Device', ondelete='cascade')
    device_serial = fields.Char(string='Device Serial')
    channel = fields.Integer()
    event_type = fields.Char(string='Alarm Type')
    status = fields.Char(string='Alarm Status')
    event_time = fields.Datetime(required=True)
    message = fields.Char(string='Message')
    image = fields.Image()
    external_id = fields.Char(string='Alarm ID', index=True, copy=False)
    raw_data = fields.Text(string='Raw Payload')

    _sql_constraints = [
        ('external_id_uniq', 'unique(external_id)', 'This alarm was already recorded.'),
    ]

    @api.model
    def _parse_event_time(self, value):
        if not value:
            return fields.Datetime.now()
        for fmt in ('%Y-%m-%d %H:%M:%S', '%Y-%m-%dT%H:%M:%S'):
            try:
                return datetime.strptime(value, fmt)
            except (TypeError, ValueError):
                continue
        try:
            numeric = float(value)
            if numeric > 1e12:
                numeric /= 1000.0
            return datetime.utcfromtimestamp(numeric)
        except (TypeError, ValueError):
            return fields.Datetime.now()

    @api.model
    def create_from_webhook(self, payload):
        """Maps a JFtech "Alarm Message Push Callback" payload to a record.
        Fields per the JFtech docs: AlarmEvent (type, before the colon),
        AlarmId, AlarmMsg, AlarmTime, Channel, SerialNumber, Status,
        PicURL."""
        external_id = payload.get('AlarmId')
        if external_id and self.search_count([('external_id', '=', str(external_id))]):
            return self.browse()
        serial = payload.get('SerialNumber')
        device = self.env['jftech.device']
        if serial:
            device = device.search([('device_serial', '=', serial)], limit=1)
        alarm_event = (payload.get('AlarmEvent') or 'unknown').split(':')[0]
        vals = {
            'device_id': device.id if device else False,
            'device_serial': serial,
            'channel': payload.get('Channel') or 0,
            'event_type': alarm_event,
            'status': payload.get('Status'),
            'event_time': self._parse_event_time(payload.get('AlarmTime')),
            'message': payload.get('AlarmMsg'),
            'external_id': str(external_id) if external_id else False,
            'raw_data': str(payload),
        }
        record = self.create(vals)
        pic_url = payload.get('PicURL')
        if pic_url:
            try:
                resp = requests.get(pic_url, timeout=15)
                resp.raise_for_status()
                record.image = base64.b64encode(resp.content)
            except requests.RequestException:
                _logger.exception("Could not download JFtech alarm image for %s", external_id)
        return record
