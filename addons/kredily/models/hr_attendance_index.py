from odoo import models, fields


class HrAttendance(models.Model):
    _inherit = 'hr.attendance'

    check_in = fields.Datetime(index=True)
    kredily_check_in_selfie = fields.Binary(string='Check-In Selfie', attachment=True)
    kredily_check_out_selfie = fields.Binary(string='Check-Out Selfie', attachment=True)
    kredily_auto_clock_out = fields.Boolean(string='Auto Clocked Out', default=False)
