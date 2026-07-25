from odoo import fields, models

class ResCompany(models.Model):
    _inherit = 'res.company'

    def _get_days_selection(self):
        return [(str(i), str(i)) for i in range(1, 32)]

    pay_cycle_start = fields.Selection(selection='_get_days_selection', string="Pay Cycle Start", default='1')
    pay_cycle_end = fields.Selection(selection='_get_days_selection', string="Pay Cycle End", default='31')
    
    leave_attendance_cycle_start = fields.Selection(selection='_get_days_selection', string="Leave & Attendance Cycle Start", default='1')
    leave_attendance_cycle_end = fields.Selection(selection='_get_days_selection', string="Leave & Attendance Cycle End", default='31')
    
    payout_date = fields.Selection(selection='_get_days_selection', string="Payout Date", default='7')
    doj_cut_off_date = fields.Selection(selection='_get_days_selection', string="DOJ Cut Off Date", default='15')
    
    decimal_value = fields.Boolean(string="Decimal Value", default=False)
    wage_esi = fields.Boolean(string="Wage ESI", default=False)
    enable_da = fields.Boolean(string="Enable DA", default=False)
