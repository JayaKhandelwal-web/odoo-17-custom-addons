from odoo import models, fields, api
from odoo.exceptions import UserError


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
    pf_ceiling = fields.Boolean(string='PF Ceiling at Rs. 25000', default=True)
    has_esi = fields.Boolean(string='Has ESI', default=True)
    pf_in_ctc = fields.Boolean(string='Employer PF included in CTC', default=True)
    pf_edli_in_ctc = fields.Boolean(string='Include EDLI & PF admin charges in CTC', default=False)
    esi_in_ctc = fields.Boolean(string='Employer ESI included in CTC', default=True)
    esi_wage_based = fields.Boolean(string='New wage-definition ESI', default=False)
    allow_individual_pf_esi_override = fields.Boolean(
        string='Allow Individual PF Override', default=True)
    has_pt = fields.Boolean(string='Deducts Professional Tax', default=False)
    allow_pt_state_override = fields.Boolean(string='Allow PT State Override', default=True)
    payroll_effective_date = fields.Date(string='Payroll Effective Date')
    pf_effective_date = fields.Date(string='PF Effective Date')
    esi_effective_date = fields.Date(string='ESI Effective Date')
    pt_effective_date = fields.Date(string='PT Effective Date')
    pt_all_states = fields.Boolean(string='PT For All States', default=True)
    pt_states = fields.Char(string='PT Applicable States', help='Comma separated state names')
    basic_pct = fields.Float(string='Basic % of CTC', default=45.0)
    pt_default_state = fields.Char(string='Default PT State')
    payslip_format = fields.Char(string='Payslip Format', default='1')
    pay_days_effective_date = fields.Date(string='Pay Days Calculation Effective Date')
    access_control_effective_date = fields.Date(string='Access Control Effective Date')

    leave_cycle_from = fields.Integer(string='Leave/Attendance Input Cycle From', default=1)
    payout_date = fields.Integer(string='Payout Date', default=7)
    doj_cutoff = fields.Integer(string='DOJ Cut-off for New Joiners', default=15)
    decimal_payslip = fields.Boolean(string='Decimal Value in Payslip', default=False)
    wage_esi_overtime = fields.Boolean(string='Wage ESI for Overtime', default=False)
    enable_da = fields.Boolean(string='Enable DA for Payroll Calculation', default=False)

    include_weekly_offs = fields.Boolean(string='Include Weekly Offs', default=True)
    include_holidays = fields.Boolean(string='Include Holidays', default=True)
    fixed_paydays = fields.Boolean(string='Fixed Paydays', default=False)
    fixed_payday_val = fields.Integer(string='Fixed Payday Value', default=30)
    show_tax_projection = fields.Boolean(string='Show Tax Projection to Employees', default=False)
    show_tax_computation = fields.Boolean(string='Show Tax Computation to Employees', default=False)

    dir_show_department = fields.Boolean(string='Show Department in Directory', default=False)
    dir_show_designation = fields.Boolean(string='Show Designation in Directory', default=False)
    dir_show_email = fields.Boolean(string='Show Work Email in Directory', default=False)
    dir_show_phone = fields.Boolean(string='Show Phone Number in Directory', default=False)
    dir_show_location = fields.Boolean(string='Show Work Location in Directory', default=False)

    decl_window_enabled = fields.Boolean(string='Declaration Window Open', default=True)
    decl_window_type = fields.Selection([
        ('monthly', 'Monthly'), ('yearly', 'Yearly'),
    ], string='Declaration Window Type', default='monthly')
    decl_month_from = fields.Char(string='Monthly Window From (Day)', default='01')
    decl_month_to = fields.Char(string='Monthly Window To (Day)', default='01')
    decl_cutoff_month = fields.Char(string='Declaration Cut-off Month', default='January')
    decl_cutoff_day = fields.Char(string='Declaration Cut-off Day', default='01')
    decl_yearly_from = fields.Date(string='Yearly Window From')
    decl_yearly_to = fields.Date(string='Yearly Window To')
    decl_apply_all = fields.Boolean(string='Declaration Window Applies To All Employees', default=False)
    decl_employee_ids = fields.Many2many(
        'hr.employee', 'kredily_payroll_settings_decl_emp_rel',
        'settings_id', 'employee_id', string='Declaration Window Applies To')
    dont_consider_hra_default = fields.Boolean(string="Don't Consider HRA By Default", default=False)
    one_time_payment_taxable = fields.Boolean(string='One-time Payment Taxable', default=False)
    mandatory_proof_submission = fields.Boolean(string='Mandatory Proof Submission', default=False)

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
            'pf_in_ctc': rec.pf_in_ctc,
            'pf_edli_in_ctc': rec.pf_edli_in_ctc,
            'esi_in_ctc': rec.esi_in_ctc,
            'esi_wage_based': rec.esi_wage_based,
            'allow_individual_pf_esi_override': rec.allow_individual_pf_esi_override,
            'has_pt': rec.has_pt,
            'allow_pt_state_override': rec.allow_pt_state_override,
            'pt_all_states': rec.pt_all_states,
            'pt_states': [x.strip() for x in (rec.pt_states or '').split(',') if x.strip()],
            'basic_pct': rec.basic_pct or 45.0,
            'pt_default_state': rec.pt_default_state or '',
            'payslip_format': rec.payslip_format or '1',
            'payroll_effective_date': rec.payroll_effective_date and rec.payroll_effective_date.strftime('%Y-%m-%d') or '',
            'pf_effective_date': rec.pf_effective_date and rec.pf_effective_date.strftime('%Y-%m-%d') or '',
            'esi_effective_date': rec.esi_effective_date and rec.esi_effective_date.strftime('%Y-%m-%d') or '',
            'pt_effective_date': rec.pt_effective_date and rec.pt_effective_date.strftime('%Y-%m-%d') or '',
            'pay_days_effective_date': rec.pay_days_effective_date and rec.pay_days_effective_date.strftime('%Y-%m-%d') or '',
            'access_control_effective_date': rec.access_control_effective_date and rec.access_control_effective_date.strftime('%Y-%m-%d') or '',
            'leave_cycle_from': rec.leave_cycle_from or 1,
            'payout_date': rec.payout_date or 7,
            'doj_cutoff': rec.doj_cutoff or 15,
            'decimal_payslip': rec.decimal_payslip,
            'wage_esi_overtime': rec.wage_esi_overtime,
            'enable_da': rec.enable_da,
            'include_weekly_offs': rec.include_weekly_offs,
            'include_holidays': rec.include_holidays,
            'fixed_paydays': rec.fixed_paydays,
            'fixed_payday_val': rec.fixed_payday_val or 30,
            'show_tax_projection': rec.show_tax_projection,
            'show_tax_computation': rec.show_tax_computation,
            'dir_show_department': rec.dir_show_department,
            'dir_show_designation': rec.dir_show_designation,
            'dir_show_email': rec.dir_show_email,
            'dir_show_phone': rec.dir_show_phone,
            'dir_show_location': rec.dir_show_location,
            'decl_window_enabled': rec.decl_window_enabled,
            'decl_window_type': rec.decl_window_type or 'monthly',
            'decl_month_from': rec.decl_month_from or '01',
            'decl_month_to': rec.decl_month_to or '01',
            'decl_cutoff_month': rec.decl_cutoff_month or 'January',
            'decl_cutoff_day': rec.decl_cutoff_day or '01',
            'decl_yearly_from': rec.decl_yearly_from and rec.decl_yearly_from.strftime('%Y-%m-%d') or '',
            'decl_yearly_to': rec.decl_yearly_to and rec.decl_yearly_to.strftime('%Y-%m-%d') or '',
            'decl_apply_all': rec.decl_apply_all,
            'decl_employee_ids': rec.decl_employee_ids.ids,
            'decl_employees': [{'id': e.id, 'name': e.name} for e in rec.decl_employee_ids],
            'dont_consider_hra_default': rec.dont_consider_hra_default,
            'one_time_payment_taxable': rec.one_time_payment_taxable,
            'mandatory_proof_submission': rec.mandatory_proof_submission,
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
        for key in ('leave_cycle_from', 'payout_date', 'doj_cutoff'):
            if key in vals:
                try:
                    write_vals[key] = int(vals[key])
                except (ValueError, TypeError):
                    pass
        for key in ('decimal_payslip', 'wage_esi_overtime', 'enable_da'):
            if key in vals:
                write_vals[key] = bool(vals[key])
        if 'has_pf' in vals:
            write_vals['has_pf'] = bool(vals['has_pf'])
        if 'employee_contribution' in vals:
            write_vals['employee_contribution'] = vals['employee_contribution'] or False
        if 'pf_ceiling' in vals:
            write_vals['pf_ceiling'] = bool(vals['pf_ceiling'])
        if 'has_esi' in vals:
            write_vals['has_esi'] = bool(vals['has_esi'])
        for key in ('pf_in_ctc', 'pf_edli_in_ctc', 'esi_in_ctc', 'esi_wage_based'):
            if key in vals:
                write_vals[key] = bool(vals[key])
        if 'allow_individual_pf_esi_override' in vals:
            write_vals['allow_individual_pf_esi_override'] = bool(vals['allow_individual_pf_esi_override'])
        if 'has_pt' in vals:
            write_vals['has_pt'] = bool(vals['has_pt'])
        if 'allow_pt_state_override' in vals:
            write_vals['allow_pt_state_override'] = bool(vals['allow_pt_state_override'])
        if 'pt_all_states' in vals:
            write_vals['pt_all_states'] = bool(vals['pt_all_states'])
        if 'pt_states' in vals:
            states = vals['pt_states'] or []
            if isinstance(states, str):
                states = states.split(',')
            write_vals['pt_states'] = ','.join(x.strip() for x in states if x and x.strip()) or False
        if 'basic_pct' in vals:
            try:
                pct = float(vals['basic_pct'])
            except (TypeError, ValueError):
                raise UserError('Basic % must be a number.')
            if not 10 <= pct <= 100:
                raise UserError('Basic must be between 10% and 100% of CTC.')
            write_vals['basic_pct'] = pct
        if 'pt_default_state' in vals:
            write_vals['pt_default_state'] = (vals['pt_default_state'] or '').strip() or False
        if 'payslip_format' in vals:
            fmt = str(vals['payslip_format'] or '1')
            if fmt in [str(i) for i in range(1, 16)] + ['Custom']:
                write_vals['payslip_format'] = fmt
        if 'payroll_effective_date' in vals:
            write_vals['payroll_effective_date'] = vals['payroll_effective_date'] or False
        if 'pf_effective_date' in vals:
            write_vals['pf_effective_date'] = vals['pf_effective_date'] or False
        if 'esi_effective_date' in vals:
            write_vals['esi_effective_date'] = vals['esi_effective_date'] or False
        if 'pt_effective_date' in vals:
            write_vals['pt_effective_date'] = vals['pt_effective_date'] or False
        if 'pay_days_effective_date' in vals:
            write_vals['pay_days_effective_date'] = vals['pay_days_effective_date'] or False
        if 'access_control_effective_date' in vals:
            write_vals['access_control_effective_date'] = vals['access_control_effective_date'] or False
        for key in ('include_weekly_offs', 'include_holidays', 'fixed_paydays',
                    'show_tax_projection', 'show_tax_computation'):
            if key in vals:
                write_vals[key] = bool(vals[key])
        if 'fixed_payday_val' in vals:
            try:
                write_vals['fixed_payday_val'] = int(vals['fixed_payday_val'])
            except (ValueError, TypeError):
                pass
        for key in ('dir_show_department', 'dir_show_designation', 'dir_show_email',
                    'dir_show_phone', 'dir_show_location'):
            if key in vals:
                write_vals[key] = bool(vals[key])
        if 'decl_window_enabled' in vals:
            write_vals['decl_window_enabled'] = bool(vals['decl_window_enabled'])
        if 'decl_window_type' in vals:
            write_vals['decl_window_type'] = vals['decl_window_type'] or 'monthly'
        for key in ('decl_month_from', 'decl_month_to', 'decl_cutoff_month', 'decl_cutoff_day'):
            if key in vals:
                write_vals[key] = vals[key] or False
        if 'decl_yearly_from' in vals:
            write_vals['decl_yearly_from'] = vals['decl_yearly_from'] or False
        if 'decl_yearly_to' in vals:
            write_vals['decl_yearly_to'] = vals['decl_yearly_to'] or False
        if 'decl_apply_all' in vals:
            write_vals['decl_apply_all'] = bool(vals['decl_apply_all'])
        if 'decl_employee_ids' in vals:
            ids = [int(i) for i in (vals['decl_employee_ids'] or [])]
            write_vals['decl_employee_ids'] = [(6, 0, ids)]
        for key in ('dont_consider_hra_default', 'one_time_payment_taxable', 'mandatory_proof_submission'):
            if key in vals:
                write_vals[key] = bool(vals[key])
        rec.write(write_vals)
        if 'pay_cycle_from' in write_vals:
            self.env['kredily.payroll'].resync_all_cycles()
        return self.get_settings()
