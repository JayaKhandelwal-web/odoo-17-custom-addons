from odoo import fields, models


class HrLeaveType(models.Model):
    _inherit = 'hr.leave.type'

    kredily_effective_date = fields.Date(string='Effective Date')
    kredily_description = fields.Char(
        string='Plain English Description',
        default='This is a default description for the Leave Type. You can customise this.')
    kredily_accrual_frequency = fields.Selection([
        ('Monthly', 'Monthly'), ('Quarterly', 'Quarterly'), ('Yearly', 'Yearly'),
    ], string='Accrual Frequency', default='Monthly')
    kredily_carry_forward_enabled = fields.Boolean(string='Carry-forward Enabled', default=False)
    kredily_leave_encash_enabled = fields.Boolean(string='Encashment Enabled', default=False)
    kredily_weekends_count_as_leave = fields.Boolean(string='Weekends Counted as Leave', default=False)
