from odoo import models, fields, api
from datetime import date
import calendar


class KredilyPayroll(models.Model):
    _name = 'kredily.payroll'
    _description = 'Kredily Payroll Run'
    _order = 'period_start desc'

    name = fields.Char(compute='_compute_name', store=True)
    period_start = fields.Date(string='Period Start', required=True)
    period_end = fields.Date(string='Period End', required=True)
    state = fields.Selection([
        ('draft', 'Draft'),
        ('pending', 'Pending'),
        ('done', 'Done'),
    ], default='draft', string='State')

    total_employees = fields.Integer(string='Total Employees', default=0)
    new_employees = fields.Integer(string='New Employees', default=0)
    payroll_completed = fields.Integer(string='Payroll Completed', default=0)
    new_payroll_completed = fields.Integer(string='New Payroll Completed', default=0)

    gross_pay = fields.Float(string='Gross Pay', default=0.0)
    net_pay = fields.Float(string='Net Pay', default=0.0)
    total_payout = fields.Integer(string='Total Payout', default=0)

    income_tax = fields.Float(string='Income Tax', default=0.0)
    pf = fields.Float(string='PF', default=0.0)
    esi = fields.Float(string='ESI', default=0.0)
    pt = fields.Float(string='PT', default=0.0)
    payslips_generated = fields.Integer(string='Payslips Generated', default=0)

    @api.depends('period_start')
    def _compute_name(self):
        for rec in self:
            if rec.period_start:
                rec.name = rec.period_start.strftime('%B %Y')
            else:
                rec.name = 'New Payroll'

    @api.model
    def get_dashboard_data(self, period_start=None):
        if not period_start:
            today = date.today()
            period_start = date(today.year, today.month, 1)
        else:
            period_start = fields.Date.from_string(period_start)

        last_day = calendar.monthrange(period_start.year, period_start.month)[1]
        period_end = date(period_start.year, period_start.month, last_day)

        record = self.search([
            ('period_start', '=', period_start),
        ], limit=1)

        if not record:
            record = self.create({
                'period_start': period_start,
                'period_end': period_end,
                'state': 'pending',
            })

        pay_register = self.env['kredily.pay.register']
        pay_register._seed_data(record)
        pay_register._compute_payroll(record.id)
        registers = pay_register.search([('payroll_id', '=', record.id), ('employee_id.active', '=', True)])

        total_employees = self.env['hr.employee'].search_count([('active', '=', True)])
        active_employees = self.env['hr.employee'].search([('active', '=', True)])
        signed_in_count = len(active_employees.filtered(lambda e: bool(e.user_id)))
        not_activated_count = total_employees - signed_in_count
        invalid_email_count = len(active_employees.filtered(lambda e: not e.work_email))
        mobile_not_verified_count = len(active_employees.filtered(lambda e: not getattr(e, 'mobile_phone', False)))
        payroll_completed = len(registers.filtered(lambda r: r.payroll_status == 'completed'))
        pending_count = len(registers.filtered(lambda r: r.payroll_status == 'pending'))
        total_payout = len(registers.filtered(lambda r: r.payout_pay_status == 'paid'))
        gross_pay = sum(registers.mapped('gross'))
        net_pay = sum(registers.mapped('net_pay'))
        income_tax = sum(registers.mapped('income_tax'))
        pf = sum(registers.mapped('pf_employee'))
        esi = sum(registers.mapped('esi_employee'))
        pt = sum(registers.mapped('pt'))
        payslips_generated = payroll_completed

        months = []
        for i in range(-2, 3):
            m = period_start.month + i
            y = period_start.year
            while m < 1:
                m += 12
                y -= 1
            while m > 12:
                m -= 12
                y += 1
            months.append({
                'year': y,
                'month': m,
                'label': date(y, m, 1).strftime('%b'),
                'active': (y == period_start.year and m == period_start.month),
            })

        return {
            'payroll_id': record.id,
            'period_start': fields.Date.to_string(period_start),
            'period_end': fields.Date.to_string(period_end),
            'period_label': period_start.strftime('%B %Y'),
            'state': record.state,
            'total_employees': total_employees,
            'not_activated_count': not_activated_count,
            'invalid_email_count': invalid_email_count,
            'mobile_not_verified_count': mobile_not_verified_count,
            'new_employees': record.new_employees,
            'payroll_completed': payroll_completed,
            'new_payroll_completed': record.new_payroll_completed,
            'gross_pay': int(gross_pay),
            'net_pay': int(net_pay),
            'total_payout': total_payout,
            'income_tax': int(income_tax),
            'pf': int(pf),
            'esi': int(esi),
            'pt': int(pt),
            'payslips_generated': payslips_generated,
            'months': months,
            'pending_count': pending_count,
        }
