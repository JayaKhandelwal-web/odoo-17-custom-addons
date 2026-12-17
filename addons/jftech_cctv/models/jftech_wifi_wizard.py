import secrets

from odoo import fields, models, _
from odoo.exceptions import UserError


class JftechCameraWifi(models.TransientModel):
    _name = 'jftech.camera.wifi'
    _description = 'Change a camera\'s WiFi network'

    camera_id = fields.Many2one('jftech.camera', required=True, ondelete='cascade')
    ssid = fields.Char(string='New WiFi name', required=True)
    password = fields.Char(string='WiFi password')
    show_password = fields.Boolean(string='Show password')

    def action_apply(self):
        self.ensure_one()
        if not self.env.user.has_group('jftech_cctv.group_jftech_cctv_manager'):
            raise UserError(_('Only CCTV managers can change a camera\'s WiFi.'))
        cam = self.camera_id.sudo()
        if cam.connection != 'local' or cam.enroll_state != 'approved' or cam.camera_family != 'openipc':
            raise UserError(_('Only an enrolled camera with the Annapurna firmware can have its WiFi changed this way.'))
        ssid = (self.ssid or '').strip()
        pw = self.password or ''
        if not ssid or len(ssid) > 32:
            raise UserError(_('The WiFi name must be 1 to 32 characters.'))
        if pw and not 8 <= len(pw) <= 63:
            raise UserError(_('A WiFi password must be 8 to 63 characters (or empty for an open network).'))
        cam.write({'wifi_change_state': 'pending', 'wifi_change_ssid': ssid, 'wifi_change_pass': pw,
                   'wifi_change_msg': False, 'wifi_change_job': secrets.token_hex(6)})
        cam.message_post(body=_('WiFi change to "%s" requested. The camera picks it up within a minute; its old WiFi '
                                'stays saved and is restored if the new one does not work.') % ssid)
        return {'type': 'ir.actions.act_window_close'}
