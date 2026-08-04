from odoo import models, fields


class HrAttendance(models.Model):
    _inherit = 'hr.attendance'

    check_in = fields.Datetime(index=True)
