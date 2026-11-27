from odoo import fields, models


class ResUsers(models.Model):
    _inherit = 'res.users'

    sf_ai_intro_seen = fields.Boolean(string='AI Insights intro seen', default=False, copy=False)

    @property
    def SELF_READABLE_FIELDS(self):
        return super().SELF_READABLE_FIELDS + ['sf_ai_intro_seen']

    @property
    def SELF_WRITEABLE_FIELDS(self):
        return super().SELF_WRITEABLE_FIELDS + ['sf_ai_intro_seen']
