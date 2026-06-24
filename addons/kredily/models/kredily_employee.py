from odoo import models, fields


class HrEmployee(models.Model):
    _inherit = 'hr.employee'

    kredily_invite_count = fields.Integer(string="Invite Count", default=0)
