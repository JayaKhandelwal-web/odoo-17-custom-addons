import datetime
import logging

from odoo import api, fields, models

_logger = logging.getLogger(__name__)

PERIODS_PER_YEAR = {'Monthly': 12, 'Quarterly': 4, 'Yearly': 1}


def _add_months(day, months):
    month_index = day.month - 1 + months
    year, month = day.year + month_index // 12, month_index % 12 + 1
    return datetime.date(year, month, 1)


class KredilyLeaveLedger(models.Model):
    """Every credit and debit of an employee's leave balance.

    The balance of a leave type in a leave year is the sum of its entries, so
    accruals, approved leave and later adjustments all show up in one place."""
    _name = 'kredily.leave.ledger'
    _description = 'Kredily Leave Ledger'
    _order = 'date desc, id desc'
    _sql_constraints = [
        ('accrual_key_uniq', 'unique(employee_id, rule_type_id, accrual_key)',
         'This accrual has already been credited.'),
    ]

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    rule_type_id = fields.Many2one('kredily.leave.rule.type', required=True, ondelete='cascade', index=True)
    leave_year = fields.Integer(required=True, index=True, help='Calendar year in which the leave year starts.')
    date = fields.Date(required=True, default=fields.Date.context_today)
    kind = fields.Selection([
        ('opening', 'Annual Credit'),
        ('accrual', 'Accrual'),
        ('adjustment', 'Adjustment'),
        ('used', 'Leave Taken'),
        ('carry_forward', 'Carried Forward'),
        ('lapse', 'Lapsed'),
        ('encashment', 'Encashed'),
    ], required=True)
    days = fields.Float(required=True, help='Positive adds to the balance, negative uses it.')
    application_id = fields.Many2one('kredily.leave.application', ondelete='cascade', index=True)
    accrual_key = fields.Char(help='Makes the nightly accrual safe to run more than once.')
    note = fields.Char()

    # ── Leave year ─────────────────────────────────────────────

    @api.model
    def leave_year_start_month(self):
        try:
            month = int(self.env['ir.config_parameter'].sudo().get_param('kredily.leave_year_start_month', 1))
        except ValueError:
            month = 1
        return month if 1 <= month <= 12 else 1

    @api.model
    def leave_year_of(self, day):
        """The leave year (named by the calendar year it starts in) that contains `day`."""
        return day.year if day.month >= self.leave_year_start_month() else day.year - 1

    @api.model
    def leave_year_start(self, leave_year):
        return datetime.date(leave_year, self.leave_year_start_month(), 1)

    # ── Balances ───────────────────────────────────────────────

    @api.model
    def balance(self, employee, rule_type, leave_year=None):
        """Return {'total', 'used', 'remaining'} for one employee and leave type."""
        if leave_year is None:
            leave_year = self.leave_year_of(fields.Date.context_today(self))
        entries = self.search([
            ('employee_id', '=', employee.id), ('rule_type_id', '=', rule_type.id),
            ('leave_year', '=', leave_year),
        ])
        total = sum(e.days for e in entries if e.days > 0)
        used = -sum(e.days for e in entries if e.kind == 'used')
        encashed = -sum(e.days for e in entries if e.kind == 'encashment')
        return {
            'total': round(total, 2), 'used': round(used, 2), 'encashed': round(encashed, 2),
            'remaining': round(sum(entries.mapped('days')), 2),
        }

    # ── Nightly accrual ────────────────────────────────────────

    @api.model
    def cron_accrue_leaves(self):
        """Credit leave to every employee assigned to a leave type, for each period
        of the current leave year whose credit date has arrived."""
        today = fields.Date.context_today(self)
        leave_year = self.leave_year_of(today)
        year_start = self.leave_year_start(leave_year)
        self._carry_forward(leave_year)
        self._lapse_carried(leave_year, today)
        created = 0
        for rule in self.env['kredily.leave.rule.type'].search([('disabled', '=', False)]):
            try:
                annual = float(rule.leaves_allowed or 0)
            except ValueError:
                continue
            if annual <= 0 or not rule.assigned_employee_ids:
                continue
            credits = self._credit_schedule(rule, annual, year_start, today)
            for emp in rule.assigned_employee_ids:
                if not self._may_accrue(rule, emp):
                    continue
                for key, credit_date, days, kind in credits:
                    if self.search_count([('employee_id', '=', emp.id), ('rule_type_id', '=', rule.id),
                                          ('accrual_key', '=', key)]):
                        continue
                    self.create({
                        'employee_id': emp.id, 'rule_type_id': rule.id, 'leave_year': leave_year,
                        'date': credit_date, 'kind': kind, 'days': days, 'accrual_key': key,
                        'note': '%s %s' % (rule.name, key),
                    })
                    created += 1
        _logger.info('Leave accrual: %d credit entries created', created)
        return True

    @api.model
    def _credit_schedule(self, rule, annual, year_start, today):
        """[(key, credit_date, days, kind)] for the periods of this leave year that are due."""
        effective = rule.effective_date or year_start
        if not rule.accrual_basis:
            if effective <= today:
                return [('%d-annual' % year_start.year, max(year_start, effective), round(annual, 2), 'opening')]
            return []
        periods = PERIODS_PER_YEAR.get(rule.accrual_frequency or 'Monthly', 12)
        step = 12 // periods
        per_period = round(annual / periods, 2)
        schedule = []
        for i in range(periods):
            start = _add_months(year_start, i * step)
            end = _add_months(year_start, (i + 1) * step) - datetime.timedelta(days=1)
            credit_date = start if rule.accrual_period == 'Start' else end
            if credit_date <= today and credit_date >= effective:
                schedule.append(('%d-P%02d' % (year_start.year, i + 1), credit_date, per_period, 'accrual'))
        return schedule

    @api.model
    def _may_accrue(self, rule, employee):
        if not rule.allowed_under_probation and employee.kredily_probation_status == 'pending':
            return False
        if not rule.allowed_under_notice and employee.kredily_resignation_status == 'approved':
            return False
        return True

    # ── Carry-forward ──────────────────────────────────────────

    @api.model
    def _carry_forward_mode(self):
        return self.env['ir.config_parameter'].sudo().get_param('kredily.leave_carry_forward_expiry', 'end_of_leave_year')

    @api.model
    def _carry_forward(self, leave_year):
        """Move unused leave from the previous leave year into this one.

        Carry-forward is off for a leave type unless it is enabled on the type. It
        carries all remaining days, or up to the type's maximum. With any expiry
        other than "never expires" only leave earned in the year is carried again,
        never leave that was itself carried in (it is used first)."""
        mode = self._carry_forward_mode()
        if mode == 'immediately':
            return 0
        previous = leave_year - 1
        year_start = self.leave_year_start(leave_year)
        created = 0
        for rule in self.env['kredily.leave.rule.type'].search([
            ('disabled', '=', False), ('carry_forward_enabled', '=', True),
        ]):
            cap = None
            if not rule.all_remaining_leaves:
                try:
                    cap = float(rule.max_leaves_carry_forward or 0)
                except ValueError:
                    cap = 0.0
                if cap <= 0:
                    continue
            key = 'carry-%d' % leave_year
            for emp in rule.assigned_employee_ids:
                if self.search_count([('employee_id', '=', emp.id), ('rule_type_id', '=', rule.id), ('accrual_key', '=', key)]):
                    continue
                entries = self.search([('employee_id', '=', emp.id), ('rule_type_id', '=', rule.id), ('leave_year', '=', previous)])
                if not entries:
                    continue
                remaining = sum(entries.mapped('days'))
                if mode == 'never_expires':
                    carryable = remaining
                else:
                    carried_in = sum(e.days for e in entries if e.kind == 'carry_forward')
                    taken = -sum(e.days for e in entries if e.kind in ('used', 'encashment'))
                    lapsed = -sum(e.days for e in entries if e.kind == 'lapse')
                    carryable = remaining - max(0.0, carried_in - taken - lapsed)
                amount = round(min(carryable, cap) if cap is not None else carryable, 2)
                if amount <= 0:
                    continue
                self.create({
                    'employee_id': emp.id, 'rule_type_id': rule.id, 'leave_year': leave_year,
                    'date': year_start, 'kind': 'carry_forward', 'days': amount, 'accrual_key': key,
                    'note': '%s carried forward from %d' % (rule.name, previous),
                })
                created += 1
        return created

    @api.model
    def _lapse_carried(self, leave_year, today):
        """With a 3-month expiry, remove carried-in leave still unused after 3 months."""
        if self._carry_forward_mode() != 'three_months_into_new_year':
            return 0
        lapse_date = _add_months(self.leave_year_start(leave_year), 3)
        if today < lapse_date:
            return 0
        created = 0
        key = 'lapse-%d' % leave_year
        for carry in self.search([('leave_year', '=', leave_year), ('kind', '=', 'carry_forward')]):
            if self.search_count([('employee_id', '=', carry.employee_id.id), ('rule_type_id', '=', carry.rule_type_id.id),
                                 ('accrual_key', '=', key)]):
                continue
            entries = self.search([('employee_id', '=', carry.employee_id.id), ('rule_type_id', '=', carry.rule_type_id.id),
                                   ('leave_year', '=', leave_year), ('date', '<', lapse_date)])
            taken = -sum(e.days for e in entries if e.kind in ('used', 'encashment'))
            carried_unused = max(0.0, carry.days - taken)
            amount = round(min(carried_unused, sum(entries.mapped('days'))), 2)
            if amount <= 0:
                continue
            self.create({
                'employee_id': carry.employee_id.id, 'rule_type_id': carry.rule_type_id.id, 'leave_year': leave_year,
                'date': lapse_date, 'kind': 'lapse', 'days': -amount, 'accrual_key': key,
                'note': 'Carried-forward leave expired after 3 months',
            })
            created += 1
        return created
