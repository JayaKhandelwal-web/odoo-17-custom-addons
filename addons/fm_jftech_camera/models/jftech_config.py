from odoo import _, fields, models
from odoo.exceptions import UserError

from .jftech_client import JFtechAPIError
from .jftech_service import DEFAULT_REGION, REGION_ENDPOINTS, get_client


class ResConfigSettings(models.TransientModel):
    _inherit = 'res.config.settings'

    jftech_region = fields.Selection(
        REGION_ENDPOINTS, string='API Region', config_parameter='fm_jftech_camera.region',
        default=DEFAULT_REGION)
    jftech_uuid = fields.Char(
        string='Open Platform UUID', config_parameter='fm_jftech_camera.uuid')
    jftech_app_key = fields.Char(
        string='AppKey', config_parameter='fm_jftech_camera.app_key')
    jftech_app_secret = fields.Char(
        string='AppSecret', config_parameter='fm_jftech_camera.app_secret')
    jftech_move_card = fields.Integer(
        string='moveCard', config_parameter='fm_jftech_camera.move_card')

    def jftech_action_test_connection(self):
        self.ensure_one()
        self.execute()
        device = self.env['jftech.device'].search([], limit=1)
        if not device:
            raise UserError(_(
                "Add at least one camera (with its Device Serial Number) under "
                "JFtech Cameras > Cameras first, then test the connection again."))
        client = get_client(self.env)
        try:
            tokens = client.get_device_tokens([device.device_serial])
        except JFtechAPIError as exc:
            raise UserError(str(exc)) from exc
        if not tokens:
            raise UserError(_(
                "Connected, but device %s was not returned - make sure it is bound "
                "to this application on JFtech.") % device.device_serial)
        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _("JFtech"),
                'message': _("Connection succeeded - received a token for %s.") % device.device_serial,
                'type': 'success',
                'sticky': False,
            },
        }
