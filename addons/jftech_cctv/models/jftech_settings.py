from odoo import api, fields, models, _
from odoo.exceptions import AccessError

from .jftech_api import REGION_ENDPOINTS

PARAMS = {
    'region': 'jftech_cctv.region',
    'uuid': 'jftech_cctv.uuid',
    'app_key': 'jftech_cctv.app_key',
    'app_secret': 'jftech_cctv.app_secret',
    'move_card': 'jftech_cctv.move_card',
    'default_username': 'jftech_cctv.default_username',
    'default_password': 'jftech_cctv.default_password',
    'retention_days': 'jftech_cctv.retention_days',
    'max_storage_gb': 'jftech_cctv.max_storage_gb',
}


class JftechSettings(models.TransientModel):
    _name = 'jftech.settings'
    _description = 'Cofe CCTV settings'

    region = fields.Selection([(k, '%s (%s)' % (k, v)) for k, v in REGION_ENDPOINTS.items()],
                              default='AS', required=True)
    uuid = fields.Char(string='UUID')
    app_key = fields.Char(string='App Key')
    app_secret = fields.Char(string='App Secret')
    default_username = fields.Char(string='Default Device Username', help='Used for cameras that have no login of their own.')
    default_password = fields.Char(string='Default Device Password')
    retention_days = fields.Integer(string='Keep recordings (days)', default=30)
    max_storage_gb = fields.Integer(string='Max recording storage (GB)', default=40,
                                    help='Safety cap: the oldest footage is deleted first when this is exceeded.')
    move_card = fields.Integer(string='Signature Move Card', default=8,
                               help='Shift modulus used by the JFTECH signature algorithm. 8 works; the docs example (2) does not.')

    @api.model
    def default_get(self, fields_list):
        res = super().default_get(fields_list)
        icp = self.env['ir.config_parameter'].sudo()
        int_defaults = {'move_card': 8, 'retention_days': 30, 'max_storage_gb': 40}
        for field, key in PARAMS.items():
            if field not in fields_list:
                continue
            val = icp.get_param(key)
            if field in int_defaults:
                res[field] = int(val or int_defaults[field])
            else:
                res[field] = val or ('AS' if field == 'region' else '')
        return res

    def action_save(self):
        self.ensure_one()
        if not self.env.user.has_group('jftech_cctv.group_jftech_cctv_manager'):
            raise AccessError(_('Only CCTV managers can change these settings.'))
        icp = self.env['ir.config_parameter'].sudo()
        for field, key in PARAMS.items():
            icp.set_param(key, str(self[field] or '').strip())
        # credentials changed: drop cached device tokens
        self.env['jftech.camera'].sudo().with_context(active_test=False).search([]).write(
            {'device_token': False, 'token_expiry': False})
        return {'type': 'ir.actions.client', 'tag': 'display_notification',
                'params': {'title': _('Saved'), 'message': _('JFTECH settings saved.'),
                           'type': 'success', 'next': {'type': 'ir.actions.act_window_close'}}}
