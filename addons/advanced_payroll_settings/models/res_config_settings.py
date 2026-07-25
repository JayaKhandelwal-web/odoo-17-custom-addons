from odoo import fields, models

class ResConfigSettings(models.TransientModel):
    _inherit = 'res.config.settings'

    pay_cycle_start = fields.Selection(related='company_id.pay_cycle_start', readonly=False)
    pay_cycle_end = fields.Selection(related='company_id.pay_cycle_end', readonly=False)
    
    leave_attendance_cycle_start = fields.Selection(related='company_id.leave_attendance_cycle_start', readonly=False)
    leave_attendance_cycle_end = fields.Selection(related='company_id.leave_attendance_cycle_end', readonly=False)
    
    payout_date = fields.Selection(related='company_id.payout_date', readonly=False)
    doj_cut_off_date = fields.Selection(related='company_id.doj_cut_off_date', readonly=False)
    
    decimal_value = fields.Boolean(related='company_id.decimal_value', readonly=False)
    wage_esi = fields.Boolean(related='company_id.wage_esi', readonly=False)
    enable_da = fields.Boolean(related='company_id.enable_da', readonly=False)
