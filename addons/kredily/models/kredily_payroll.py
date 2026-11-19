from odoo import models, fields, api
from datetime import date, timedelta
import calendar
from .kredily_salary_formula import cycle_dates


class KredilyPayroll(models.Model):
    _name = 'kredily.payroll'
    _description = 'Kredily Payroll Run'
    _order = 'period_start desc'

    name = fields.Char(compute='_compute_name', store=True)
    period_start = fields.Date(string='Period Start', required=True)
    period_end = fields.Date(string='Period End', required=True)
    cycle_start = fields.Date(string='Cycle Start')
    cycle_end = fields.Date(string='Cycle End')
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

    @api.depends('period_start', 'cycle_start', 'cycle_end')
    def _compute_name(self):
        for rec in self:
            if rec.period_start:
                rec.name = rec.period_start.strftime('%B %Y')
                if rec.cycle_start and rec.cycle_end and (
                        rec.cycle_start.day != 1 or rec.cycle_end.month != rec.cycle_start.month):
                    rec.name += ' (%s - %s)' % (rec.cycle_start.strftime('%d %b'), rec.cycle_end.strftime('%d %b'))
            else:
                rec.name = 'New Payroll'

    def sync_cycle_dates(self):
        """Stamp each payroll with the dates of its pay cycle under the
        current "Pay Cycle From" setting (month + N-day cycles)."""
        n = int(self.env['kredily.payroll.settings'].get_settings().get('pay_cycle_from') or 1)
        for rec in self:
            if not rec.period_start:
                continue
            cs, ce = cycle_dates(rec.period_start, n)
            if rec.cycle_start != cs or rec.cycle_end != ce:
                rec.write({'cycle_start': cs, 'cycle_end': ce})

    @api.model
    def resync_all_cycles(self):
        self.search([]).sync_cycle_dates()

    @api.model
    def _cycle_label_month(self, today=None):
        """First day of the month labelling the pay cycle that contains today
        (with "Pay Cycle From" N > 1 the cycle runs day N of the previous month
        to day N-1 of the labelled month)."""
        today = today or date.today()
        n = int(self.env['kredily.payroll.settings'].get_settings().get('pay_cycle_from') or 1)
        if n > 1 and today.day >= n:
            return date(today.year + (today.month == 12), today.month % 12 + 1, 1)
        return date(today.year, today.month, 1)

    @api.model
    def active_period_start(self, today=None):
        """The cycle payroll is working on: the first cycle, from the Payroll
        Effective Date onwards, that is not completely run yet. Cycles with
        nothing calculated count as unfinished. When every cycle up to today is
        done, today's cycle is shown."""
        current = self._cycle_label_month(today)
        settings = self.env['kredily.payroll.settings'].get_settings()
        raw = settings.get('payroll_effective_date')
        if raw:
            start = date.fromisoformat(raw[:10]).replace(day=1)
        else:
            first = self.env['kredily.pay.register'].search(
                [('payroll_status', '=', 'completed')], order='id asc', limit=1)
            start = first.payroll_id.period_start.replace(day=1) if first and first.payroll_id.period_start else current
        if start > current:
            return current
        counts = {}
        groups = self.env['kredily.pay.register'].read_group(
            [('employee_id.active', '=', True), ('payroll_id.period_start', '>=', start),
             ('pay_status', 'not in', ['Joins next cycle', 'No salary assigned'])],
            ['payroll_id'], ['payroll_id', 'payroll_status'], lazy=False)
        by_payroll = {}
        for g in groups:
            by_payroll.setdefault(g['payroll_id'][0], {})[g['payroll_status']] = g['__count']
        for rec in self.search([('period_start', '>=', start)]):
            counts[rec.period_start.replace(day=1)] = by_payroll.get(rec.id, {})
        month = start
        while month <= current:
            c = counts.get(month)
            if not c or c.get('pending'):
                return month
            month = date(month.year + (month.month == 12), month.month % 12 + 1, 1)
        return current

    @api.model
    def get_dashboard_data(self, period_start=None, refresh=True):
        """refresh=False is a read-only call (home dashboard): it never creates a
        payroll record or recomputes the pay register, it only reads what is stored."""
        if not period_start:
            # No month asked for: open the cycle that is active right now.
            period_start = self.active_period_start()
        else:
            period_start = fields.Date.from_string(period_start)

        last_day = calendar.monthrange(period_start.year, period_start.month)[1]
        period_end = date(period_start.year, period_start.month, last_day)

        record = self.search([
            ('period_start', '=', period_start),
        ], limit=1)

        if not record and refresh:
            record = self.create({
                'period_start': period_start,
                'period_end': period_end,
                'state': 'pending',
            })

        pay_cycle_from = self.env['kredily.payroll.settings'].get_settings().get('pay_cycle_from') or 1
        pay_register = self.env['kredily.pay.register']
        if record and refresh:
            record.sync_cycle_dates()
            pay_register._seed_data(record)
            pay_register._compute_payroll(record.id)
        if record:
            registers = pay_register.search([('payroll_id', '=', record.id), ('employee_id.active', '=', True)])
        else:
            registers = pay_register.browse()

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
        # Six months back, the current month, and six forward, so earlier payrolls can be reached.
        for i in range(-6, 7):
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
            'payroll_id': record.id if record else False,
            'avg_presence_pct': avg_presence_pct,
            'attrition_pct': attrition_pct,
            # The pay cycle ("Pay Cycle From" setting) the month label covers.
            'period_start': fields.Date.to_string(cycle_dates(period_start, pay_cycle_from)[0]),
            'period_end': fields.Date.to_string(cycle_dates(period_start, pay_cycle_from)[1]),
            'month_start': fields.Date.to_string(period_start),
            'period_label': period_start.strftime('%B %Y'),
            'state': record.state if record else 'pending',
            'total_employees': total_employees,
            'not_activated_count': not_activated_count,
            'invalid_email_count': invalid_email_count,
            'mobile_not_verified_count': mobile_not_verified_count,
            'new_employees': record.new_employees if record else 0,
            'payroll_completed': payroll_completed,
            'new_payroll_completed': record.new_payroll_completed if record else 0,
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
