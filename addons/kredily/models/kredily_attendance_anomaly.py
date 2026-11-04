import datetime
import logging

import pytz

from odoo import api, fields, models

_logger = logging.getLogger(__name__)

SATURDAY, SUNDAY = 5, 6
BACKFILL_DAYS = 3
ANOMALY_LABELS = {
    'late_in': 'Late Login',
    'early_out': 'Early Leaving',
    'short_hours': 'Short Work Duration',
    'missed_punch': 'Missed Punch',
}
PENALTY_LABELS = {'none': 'None', 'half_day': 'Half Day', 'full_day': 'Full Day'}
LEAVE_LABELS = {
    'casual_leave': 'Casual Leave',
    'earned_leave': 'Earned Leave',
    'loss_of_pay': 'Loss of Pay',
}


def _parse_clock(text, default):
    """'10:30 AM' / '07:30 PM' / '19:30' -> datetime.time."""
    text = (text or '').strip()
    for fmt in ('%I:%M %p', '%H:%M'):
        try:
            return datetime.datetime.strptime(text, fmt).time()
        except ValueError:
            continue
    return default


def _parse_hhmm(text, default_minutes):
    """'00:10' -> 10 minutes."""
    try:
        hours, minutes = (text or '').split(':')
        return int(hours) * 60 + int(minutes)
    except ValueError:
        return default_minutes


class KredilyAttendanceAnomaly(models.Model):
    """One row per employee/day/anomaly found by the nightly attendance job.

    A row carries a penalty only when the employee has gone past the free
    allowance in the attendance rule for the month; the Penalty Log tab lists
    those rows."""
    _name = 'kredily.attendance.anomaly'
    _description = 'Kredily Attendance Anomaly'
    _order = 'date desc, id desc'
    _sql_constraints = [
        ('employee_date_type_uniq', 'unique(employee_id, date, anomaly_type)',
         'This anomaly is already recorded for the employee and day.'),
    ]

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    date = fields.Date(required=True, index=True)
    month = fields.Char(compute='_compute_month', store=True, index=True)
    anomaly_type = fields.Selection(
        [(k, v) for k, v in ANOMALY_LABELS.items()], required=True)
    minutes = fields.Integer(help='Minutes late / early / short for this day.')
    rule_id = fields.Many2one('kredily.attendance.rule', ondelete='set null')
    penalty_type = fields.Selection(
        [(k, v) for k, v in PENALTY_LABELS.items()], default='none', required=True)
    penalty_days = fields.Float(default=0.0)
    leave_type = fields.Char(help='Leave types the penalty was settled from, e.g. "Casual Leave, Loss of Pay".')
    lop_penalty_days = fields.Float(help='Part of the penalty that could not be covered by leave balance and becomes Loss of Pay.')
    reverted = fields.Boolean(default=False)
    reverted_by_id = fields.Many2one('res.users', ondelete='set null')
    applied_on = fields.Date()

    @api.depends('date')
    def _compute_month(self):
        for rec in self:
            rec.month = rec.date.strftime('%Y-%m') if rec.date else False

    # ── Nightly job ────────────────────────────────────────────

    @api.model
    def cron_process_attendance(self):
        """Auto clock-out stale punches, then evaluate the last few days."""
        today = fields.Date.context_today(self)
        self._auto_clock_out(today)
        for offset in range(1, BACKFILL_DAYS + 1):
            self._process_day(today - datetime.timedelta(days=offset))
        return True

    @api.model
    def _employee_tz(self, employee):
        return pytz.timezone(employee.tz or self.env.user.tz or 'UTC')

    @api.model
    def _rule_for(self, employee, default_rule):
        return employee.kredily_attendance_rule_id or default_rule

    @api.model
    def _auto_clock_out(self, today):
        """Close punches left open from a previous day at the rule's shift end."""
        default_rule = self.env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)
        cutoff = datetime.datetime.combine(today, datetime.time.min)
        stale = self.env['hr.attendance'].search([
            ('check_out', '=', False), ('check_in', '<', cutoff),
        ])
        for att in stale:
            rule = self._rule_for(att.employee_id, default_rule)
            if rule and not rule.auto_clock_out_enabled:
                continue
            tz = self._employee_tz(att.employee_id)
            local_in = pytz.utc.localize(att.check_in).astimezone(tz)
            shift_end = _parse_clock(rule.out_time if rule else None, datetime.time(19, 30))
            local_out = tz.localize(datetime.datetime.combine(local_in.date(), shift_end))
            if local_out <= local_in:
                full_day = _parse_hhmm(rule.full_day_hours if rule else None, 7 * 60)
                local_out = local_in + datetime.timedelta(minutes=full_day)
            att.write({
                'check_out': local_out.astimezone(pytz.utc).replace(tzinfo=None),
                'kredily_auto_clock_out': True,
            })
            self._record(att.employee_id, local_in.date(), 'missed_punch', 0, rule)
        self._apply_penalties()

    @api.model
    def _is_non_working_day(self, employee, day, holidays, leave_days, regularised):
        if day.weekday() == SUNDAY:
            return True
        if day in holidays:
            return True
        if (employee.id, day) in leave_days or (employee.id, day) in regularised:
            return True
        return False

    @api.model
    def _process_day(self, day):
        env = self.env
        default_rule = env['kredily.attendance.rule'].search([('is_default', '=', True)], limit=1)
        holidays = set(env['kredily.holiday'].search([
            ('date', '=', day), ('holiday_type', '=', 'mandatory')]).mapped('date'))
        leave_days = set()
        for lv in env['kredily.leave.application'].search([
            ('status', '=', 'approved'), ('start_date', '<=', day), ('end_date', '>=', day),
        ]):
            leave_days.add((lv.employee_id.id, day))
        regularised = {(r.employee_id.id, day) for r in env['kredily.regularisation.request'].search([
            ('status', '=', 'approved'), ('attendance_date', '=', day)])}

        Credit = env['kredily.attendance.credit']
        employees = env['hr.employee'].search([('active', '=', True)])
        for emp in employees:
            rule = self._rule_for(emp, default_rule)
            if not rule:
                continue
            tz = self._employee_tz(emp)
            start = tz.localize(datetime.datetime.combine(day, datetime.time.min))
            end = start + datetime.timedelta(days=1)
            atts = env['hr.attendance'].search([
                ('employee_id', '=', emp.id),
                ('check_in', '>=', start.astimezone(pytz.utc).replace(tzinfo=None)),
                ('check_in', '<', end.astimezone(pytz.utc).replace(tzinfo=None)),
            ], order='check_in asc')
            if not atts:
                continue  # absent: handled by leave/LOP, not by the penalty rules
            if any(a.kredily_auto_clock_out or not a.check_out for a in atts):
                continue  # missed punch: logged by the auto clock-out step
            if day.weekday() == SUNDAY or day in holidays:
                if rule.comp_off_enabled:
                    Credit._record_comp_off(emp, day, rule, atts)
                continue
            if (emp.id, day) in leave_days:
                continue
            if rule.overtime_enabled:
                Credit._record_overtime(emp, day, rule, atts, tz)
            if rule.anomaly_tracking and (emp.id, day) not in regularised:
                self._evaluate_attendance(emp, rule, day, atts, tz)
        self._apply_penalties()

    @api.model
    def _evaluate_attendance(self, emp, rule, day, atts, tz):
        first_in = pytz.utc.localize(atts[0].check_in).astimezone(tz)
        last_out = pytz.utc.localize(atts[-1].check_out).astimezone(tz)
        worked_min = sum((a.check_out - a.check_in).total_seconds() for a in atts) / 60.0

        if rule.in_time_enabled and rule.pen_in_time_enabled:
            shift_in = tz.localize(datetime.datetime.combine(day, _parse_clock(rule.in_time, datetime.time(10, 30))))
            late = (first_in - shift_in).total_seconds() / 60.0 - _parse_hhmm(rule.in_time_grace, 10)
            if late > 0:
                self._record(emp, day, 'late_in', int(late), rule)
        if rule.out_time_enabled and rule.pen_out_time_enabled:
            shift_out = tz.localize(datetime.datetime.combine(day, _parse_clock(rule.out_time, datetime.time(19, 30))))
            early = (shift_out - last_out).total_seconds() / 60.0 - _parse_hhmm(rule.out_time_grace, 30)
            if early > 0:
                self._record(emp, day, 'early_out', int(early), rule)
        if rule.work_duration_enabled and rule.pen_work_duration_enabled:
            full_day = _parse_hhmm(rule.full_day_hours, 7 * 60)
            if worked_min < full_day:
                self._record(emp, day, 'short_hours', int(full_day - worked_min), rule)

    @api.model
    def _record(self, emp, day, anomaly_type, minutes, rule):
        existing = self.search([
            ('employee_id', '=', emp.id), ('date', '=', day), ('anomaly_type', '=', anomaly_type)], limit=1)
        if existing:
            return existing
        return self.create({
            'employee_id': emp.id,
            'date': day,
            'anomaly_type': anomaly_type,
            'minutes': minutes,
            'rule_id': rule.id if rule else False,
        })

    # Rule fields per anomaly type: (allowed, interval, penalty, deduction order)
    _PENALTY_FIELDS = {
        'late_in': ('pen_in_time_allowed', 'pen_in_time_interval', 'pen_in_time_penalty', 'pen_in_time_deduction'),
        'early_out': ('pen_out_time_allowed', 'pen_out_time_interval', 'pen_out_time_penalty', 'pen_out_time_deduction'),
        'short_hours': ('pen_work_duration_allowed', 'pen_work_duration_interval', 'pen_work_duration_penalty', 'pen_work_duration_deduction'),
    }

    @api.model
    def _apply_penalties(self):
        """Turn the month's anomaly counts into penalties.

        An employee gets `allowed` free anomalies per month. After that, one
        penalty applies on every `interval`-th further anomaly (allowed + interval,
        allowed + 2 * interval, ...). Reverted rows keep their place in the count."""
        pending = self.search([('penalty_type', '=', 'none'), ('reverted', '=', False)])
        keys = {(r.employee_id.id, r.month, r.anomaly_type) for r in pending
                if r.anomaly_type in self._PENALTY_FIELDS}
        today = fields.Date.context_today(self)
        for emp_id, month, anomaly_type in keys:
            rows = self.search([
                ('employee_id', '=', emp_id), ('month', '=', month), ('anomaly_type', '=', anomaly_type),
            ], order='date asc, id asc')
            rule = rows[:1].rule_id
            if not rule or not rule.penalty_rules_enabled:
                continue
            allowed_f, interval_f, penalty_f, deduction_f = self._PENALTY_FIELDS[anomaly_type]
            allowed = rule[allowed_f] or 0
            interval = max(1, rule[interval_f] or 1)
            penalty = rule[penalty_f] or 'half_day'
            for count, row in enumerate(rows, start=1):
                if row.penalty_type != 'none' or row.reverted:
                    continue
                if count > allowed and (count - allowed) % interval == 0:
                    days = 1.0 if penalty == 'full_day' else 0.5
                    used, lop_days = row._settle_from_leave(rule[deduction_f], days)
                    row.write({
                        'penalty_type': penalty,
                        'penalty_days': days,
                        'leave_type': ', '.join(used) if used else 'Loss of Pay',
                        'lop_penalty_days': lop_days,
                        'applied_on': today,
                    })

    # ── Settling a penalty against leave balance ───────────────

    def _find_leave_type(self, key):
        """Leave rule type for a deduction-order key such as 'casual_leave'."""
        label = LEAVE_LABELS.get(key)
        if not label or key == 'loss_of_pay':
            return self.env['kredily.leave.rule.type']
        Type = self.env['kredily.leave.rule.type']
        return Type.search([('disabled', '=', False), '|', ('name', '=ilike', label),
                            ('name', 'ilike', label.split()[0])], limit=1)

    def _settle_from_leave(self, order, days):
        """Take `days` off the leave balances named in the rule's deduction
        order (first listed first). What the balances cannot cover is Loss of
        Pay. Returns ([leave names used], loss-of-pay days)."""
        self.ensure_one()
        Ledger = self.env['kredily.leave.ledger'].sudo()
        remaining, used = days, []
        for key in [k.strip() for k in (order or 'loss_of_pay').split(',') if k.strip()]:
            if remaining <= 0:
                break
            if key == 'loss_of_pay':
                break
            leave_type = self._find_leave_type(key)
            if not leave_type:
                continue
            year = Ledger.leave_year_of(self.date)
            available = Ledger.balance(self.employee_id, leave_type, year)['remaining']
            take = min(max(available, 0.0), remaining)
            if take <= 0:
                continue
            Ledger.create({
                'employee_id': self.employee_id.id, 'rule_type_id': leave_type.id,
                'leave_year': year, 'date': self.date, 'kind': 'adjustment', 'days': -take,
                'accrual_key': 'penalty-%d' % self.id,
                'note': 'Attendance penalty on %s' % self.date,
            })
            used.append(leave_type.name)
            remaining -= take
        if remaining > 0:
            used.append('Loss of Pay')
        return used, round(max(remaining, 0.0), 2)

    def action_revert(self, user=None):
        """Revert a penalty: give leave back and drop its Loss of Pay."""
        for row in self:
            self.env['kredily.leave.ledger'].sudo().search([
                ('employee_id', '=', row.employee_id.id), ('accrual_key', '=', 'penalty-%d' % row.id)]).unlink()
            row.write({'reverted': True, 'lop_penalty_days': 0.0,
                       'reverted_by_id': (user or self.env.user).id})
        return True

    # ── Penalty Log feed ───────────────────────────────────────

    def _to_penalty_row(self):
        emp = self.employee_id
        parts = (emp.name or '').strip().split()
        initials = ((parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')) if parts else '?').upper()
        colors = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32',
                  '#f57c00', '#5d4037', '#455a64']
        return {
            'id': self.id,
            'entry_id': emp._payroll_id(),
            'name': emp.name or '',
            'avatar': initials,
            'avatar_color': colors[emp.id % len(colors)],
            'anomaly_type': ANOMALY_LABELS.get(self.anomaly_type, self.anomaly_type),
            'penalty_type': PENALTY_LABELS.get(self.penalty_type, ''),
            'leave_type': self.leave_type or '',
            'deduction': '%.1f' % self.penalty_days,
            'month': self.date.strftime('%b %Y') if self.date else '',
            'date': self.date.strftime('%d-%m-%Y') if self.date else '',
            'applied_on': self.applied_on.strftime('%d-%m-%Y') if self.applied_on else '',
            'reverted': self.reverted,
        }
