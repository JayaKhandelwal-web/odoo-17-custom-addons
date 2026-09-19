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
    allow_individual_pf_esi_override = fields.Boolean(
        string='Allow Individual PF Override', default=True)
    has_pt = fields.Boolean(string='Deducts Professional Tax', default=False)
    payroll_effective_date = fields.Date(string='Payroll Effective Date')
    pf_effective_date = fields.Date(string='PF Effective Date')
    esi_effective_date = fields.Date(string='ESI Effective Date')
    pay_days_effective_date = fields.Date(string='Pay Days Calculation Effective Date')
    access_control_effective_date = fields.Date(string='Access Control Effective Date')

    dir_show_department = fields.Boolean(string='Show Department in Directory', default=False)
    dir_show_designation = fields.Boolean(string='Show Designation in Directory', default=False)
    dir_show_email = fields.Boolean(string='Show Work Email in Directory', default=False)
    dir_show_phone = fields.Boolean(string='Show Phone Number in Directory', default=False)
    dir_show_location = fields.Boolean(string='Show Work Location in Directory', default=False)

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
            'allow_individual_pf_esi_override': rec.allow_individual_pf_esi_override,
            'has_pt': rec.has_pt,
            'payroll_effective_date': rec.payroll_effective_date and rec.payroll_effective_date.strftime('%Y-%m-%d') or '',
            'pf_effective_date': rec.pf_effective_date and rec.pf_effective_date.strftime('%Y-%m-%d') or '',
            'esi_effective_date': rec.esi_effective_date and rec.esi_effective_date.strftime('%Y-%m-%d') or '',
            'pay_days_effective_date': rec.pay_days_effective_date and rec.pay_days_effective_date.strftime('%Y-%m-%d') or '',
            'access_control_effective_date': rec.access_control_effective_date and rec.access_control_effective_date.strftime('%Y-%m-%d') or '',
            'dir_show_department': rec.dir_show_department,
            'dir_show_designation': rec.dir_show_designation,
            'dir_show_email': rec.dir_show_email,
            'dir_show_phone': rec.dir_show_phone,
            'dir_show_location': rec.dir_show_location,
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
        if 'allow_individual_pf_esi_override' in vals:
            write_vals['allow_individual_pf_esi_override'] = bool(vals['allow_individual_pf_esi_override'])
        if 'has_pt' in vals:
            write_vals['has_pt'] = bool(vals['has_pt'])
        if 'payroll_effective_date' in vals:
            write_vals['payroll_effective_date'] = vals['payroll_effective_date'] or False
        if 'pf_effective_date' in vals:
            write_vals['pf_effective_date'] = vals['pf_effective_date'] or False
        if 'esi_effective_date' in vals:
            write_vals['esi_effective_date'] = vals['esi_effective_date'] or False
        if 'pay_days_effective_date' in vals:
            write_vals['pay_days_effective_date'] = vals['pay_days_effective_date'] or False
        if 'access_control_effective_date' in vals:
            write_vals['access_control_effective_date'] = vals['access_control_effective_date'] or False
        for key in ('dir_show_department', 'dir_show_designation', 'dir_show_email',
                    'dir_show_phone', 'dir_show_location'):
            if key in vals:
                write_vals[key] = bool(vals[key])
        rec.write(write_vals)
        return self.get_settings()
