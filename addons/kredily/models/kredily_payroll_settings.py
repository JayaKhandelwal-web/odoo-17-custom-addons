from odoo import models, fields, api


class KredilyPayrollSettings(models.Model):
    _name = 'kredily.payroll.settings'
    _description = 'Kredily Payroll Settings'

    pay_cycle_from = fields.Integer(string='Pay Cycle From', default=1)
    has_pf = fields.Boolean(string='Has PF', default=True)
    employee_contribution = fields.Selection([
        ('basic_12', 'Basic * 12%'),
        ('basic_sa_12', '(Basic + Special Allowance) * 12%'),
        ('basic_da_12', '(Basic + Da) * 12%'),
    ], string='Employee Contribution')
    pf_ceiling = fields.Boolean(string='PF Ceiling at Rs. 15000', default=True)
    has_esi = fields.Boolean(string='Has ESI', default=True)
    has_pt = fields.Boolean(string='Deducts Professional Tax', default=False)

    @api.model
    def _get_record(self):
        rec = self.search([], limit=1)
        if not rec:
            rec = self.create({})
        return rec

    @api.model
    def get_settings(self):
        rec = self._get_record()
        pay_cycle_from = rec.pay_cycle_from or 1
        pay_cycle_to = 31 if pay_cycle_from == 1 else pay_cycle_from - 1
        return {
            'pay_cycle_from': pay_cycle_from,
            'pay_cycle_to': pay_cycle_to,
            'has_pf': rec.has_pf,
            'employee_contribution': rec.employee_contribution or '',
            'pf_ceiling': rec.pf_ceiling,
            'has_esi': rec.has_esi,
            'has_pt': rec.has_pt,
        }

    @api.model
    def save_settings(self, vals):
        rec = self._get_record()
        write_vals = {}
        if 'pay_cycle_from' in vals:
            try:
                write_vals['pay_cycle_from'] = int(vals['pay_cycle_from'])
            except (ValueError, TypeError):
                pass
        if 'has_pf' in vals:
            write_vals['has_pf'] = bool(vals['has_pf'])
        if 'employee_contribution' in vals:
            write_vals['employee_contribution'] = vals['employee_contribution'] or False
        if 'pf_ceiling' in vals:
            write_vals['pf_ceiling'] = bool(vals['pf_ceiling'])
        if 'has_esi' in vals:
            write_vals['has_esi'] = bool(vals['has_esi'])
        if 'has_pt' in vals:
            write_vals['has_pt'] = bool(vals['has_pt'])
        rec.write(write_vals)
        return self.get_settings()
