import json
import logging

from odoo import http
from odoo.http import request

_logger = logging.getLogger(__name__)


class JftechWebhookController(http.Controller):
    """Receives JFtech's Alarm Message Push Callback: a POST with
    Content-Type application/x-www-form-urlencoded and a single `param`
    field holding a JSON string (AlarmEvent, AlarmId, AlarmMsg, AlarmTime,
    Channel, SerialNumber, Status, PicURL - see "Alarm Message Push
    Callback" in the JFtech docs). A device only pushes here once
    subscribed via jftech.device's "Subscribe to Alarms" action."""

    @http.route('/jftech/webhook', type='http', auth='public', methods=['POST'], csrf=False)
    def jftech_webhook(self, **kwargs):
        raw_param = kwargs.get('param') or request.httprequest.form.get('param')
        payload = {}
        if raw_param:
            try:
                payload = json.loads(raw_param)
            except ValueError:
                _logger.warning("JFtech webhook: could not parse param as JSON: %s", raw_param)
        if not payload:
            raw_body = request.httprequest.get_data(as_text=True)
            try:
                payload = json.loads(raw_body) if raw_body else dict(kwargs)
            except ValueError:
                payload = dict(kwargs)
        try:
            request.env['jftech.event'].sudo().create_from_webhook(payload)
        except Exception:
            _logger.exception("Failed to process JFtech webhook payload: %s", payload)
            return request.make_json_response({'status': 'error'}, status=500)
        return request.make_json_response({'status': 'ok'})
