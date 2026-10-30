from odoo import models, fields, api
from datetime import date, timedelta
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
        missing_pan_count = len(registers.filtered(lambda r: not r.pan_number))
        missing_bank_count = len(registers.filtered(lambda r: not r.bank_account))

        months = []
        for i in range(0, 7):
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

        # Avg Presence: share of (employee x weekday) slots this month-to-date
        # that have at least one check-in, across all currently active employees.
        month_start = date(period_start.year, period_start.month, 1)
        today = date.today()
        cursor_date = month_start
        weekdays_elapsed = 0
        while cursor_date <= min(today, period_end):
            if cursor_date.weekday() < 5:
                weekdays_elapsed += 1
            cursor_date += timedelta(days=1)
        if weekdays_elapsed and total_employees:
            month_attendances = self.env['hr.attendance'].search_read([
                ('employee_id', 'in', active_employees.ids),
                ('check_in', '>=', fields.Datetime.to_datetime(month_start)),
                ('check_in', '<', fields.Datetime.to_datetime(today + timedelta(days=1))),
            ], ['employee_id', 'check_in'])
            present_pairs = len({
                (a['employee_id'][0], fields.Datetime.context_timestamp(self, a['check_in']).date())
                for a in month_attendances
            })
            avg_presence_pct = min(100, round(100 * present_pairs / (weekdays_elapsed * total_employees)))
        else:
            avg_presence_pct = 0

        # Attrition (30D): employees whose departure was recorded in the last
        # 30 days, against the workforce base (still-active + those departures).
        cutoff = today - timedelta(days=30)
        departed_30d = self.env['hr.employee'].search_count([
            ('active', '=', False), ('departure_date', '>=', cutoff), ('departure_date', '<=', today),
        ])
        attrition_base = total_employees + departed_30d
        attrition_pct = round(100 * departed_30d / attrition_base) if attrition_base else 0

        return {
            'payroll_id': record.id,
            'avg_presence_pct': avg_presence_pct,
            'attrition_pct': attrition_pct,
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
            'missing_pan_count': missing_pan_count,
            'missing_bank_count': missing_bank_count,
        }
