import datetime
import math

import pytz

from odoo import api, fields, models

from .kredily_attendance_anomaly import _parse_clock, _parse_hhmm


def _fmt_minutes(minutes):
    hours, mins = divmod(int(max(0, minutes)), 60)
    return '%dh %dm' % (hours, mins)


class KredilyAttendanceCredit(models.Model):
    """Overtime and comp-off earned by an employee on a day, written by the
    nightly attendance job from the employee's attendance rule."""
    _name = 'kredily.attendance.credit'
    _description = 'Kredily Attendance Overtime / Comp-Off'
    _order = 'date desc, id desc'
    _sql_constraints = [
        ('employee_date_kind_uniq', 'unique(employee_id, date, kind)',
         'Overtime / comp-off is already recorded for the employee and day.'),
    ]

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    date = fields.Date(required=True, index=True)
    month = fields.Char(compute='_compute_month', store=True, index=True)
    kind = fields.Selection([('overtime', 'Overtime'), ('comp_off', 'Comp Off')], required=True, index=True)
    rule_id = fields.Many2one('kredily.attendance.rule', ondelete='set null')
    first_in = fields.Datetime()
    last_out = fields.Datetime()
    work_minutes = fields.Integer()
    break_minutes = fields.Integer()
    overtime_minutes = fields.Integer()
    comp_off_days = fields.Float()
    status = fields.Selection([
        ('open', 'Open'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('pending', 'Pending'),
        ('credited', 'Credited'),
        ('reverted', 'Reverted'),
    ], required=True, default='open')
    decided_by_id = fields.Many2one('res.users', ondelete='set null')
    decided_on = fields.Datetime()

    @api.depends('date')
    def _compute_month(self):
        for rec in self:
            rec.month = rec.date.strftime('%Y-%m') if rec.date else False

    # ── Calculation (called by the nightly job) ────────────────

    @api.model
    def _overtime_minutes(self, rule, day, atts, tz):
        """Overtime for a working day under the rule's overtime settings."""
        first_in = pytz.utc.localize(atts[0].check_in).astimezone(tz)
        last_out = pytz.utc.localize(atts[-1].check_out).astimezone(tz)
        session_min = sum((a.check_out - a.check_in).total_seconds() for a in atts) / 60.0
        span_min = (last_out - first_in).total_seconds() / 60.0
        worked = span_min if rule.overtime_break_impact == 'including' else session_min

        shift_in = tz.localize(datetime.datetime.combine(day, _parse_clock(rule.in_time, datetime.time(10, 30))))
        shift_out = tz.localize(datetime.datetime.combine(day, _parse_clock(rule.out_time, datetime.time(19, 30))))

        if rule.overtime_before_shift_enabled or rule.overtime_after_shift_enabled:
            ot = 0.0
            if rule.overtime_before_shift_enabled:
                ot += max(0.0, (shift_in - first_in).total_seconds() / 60.0)
            if rule.overtime_after_shift_enabled:
                ot += max(0.0, (last_out - shift_out).total_seconds() / 60.0)
        elif rule.overtime_basis == 'min_work_hours':
            ot = worked - (rule.overtime_min_work_hours or 0.0) * 60.0
        else:
            ot = worked - max(0.0, (shift_out - shift_in).total_seconds() / 60.0)

        if ot <= (rule.overtime_ignore_up_till or 0):
            return 0
        hours, rem = divmod(int(ot), 60)
        if rem >= (rule.overtime_round_up_from or 60):
            return (hours + 1) * 60
        return int(ot)

    @api.model
    def _record_overtime(self, emp, day, rule, atts, tz):
        minutes = self._overtime_minutes(rule, day, atts, tz)
        if minutes <= 0 or self.search_count([
            ('employee_id', '=', emp.id), ('date', '=', day), ('kind', '=', 'overtime')]):
            return
        self.create(self._base_vals(emp, day, rule, atts, 'overtime') | {
            'overtime_minutes': minutes,
            'status': 'open' if rule.overtime_approval_enabled else 'approved',
        })

    @api.model
    def _record_comp_off(self, emp, day, rule, atts):
        """Worked on a week-off / holiday: a full day when the work duration reaches
        the rule's full-day hours, half a day at the half-day hours, otherwise nothing."""
        worked = sum((a.check_out - a.check_in).total_seconds() for a in atts) / 60.0
        if worked >= _parse_hhmm(rule.full_day_hours, 7 * 60):
            days = 1.0
        elif worked >= _parse_hhmm(rule.half_day_hours, 4 * 60):
            days = 0.5
        else:
            return
        if self.search_count([('employee_id', '=', emp.id), ('date', '=', day), ('kind', '=', 'comp_off')]):
            return
        self.create(self._base_vals(emp, day, rule, atts, 'comp_off') | {
            'comp_off_days': days,
            'status': 'credited' if rule.comp_off_auto_approve_enabled else 'pending',
        })

    @api.model
    def _base_vals(self, emp, day, rule, atts, kind):
        session_min = sum((a.check_out - a.check_in).total_seconds() for a in atts) / 60.0
        span_min = (atts[-1].check_out - atts[0].check_in).total_seconds() / 60.0
        return {
            'employee_id': emp.id,
            'date': day,
            'kind': kind,
            'rule_id': rule.id,
            'first_in': atts[0].check_in,
            'last_out': atts[-1].check_out,
            'work_minutes': int(session_min),
            'break_minutes': int(max(0.0, span_min - session_min)),
        }

    # ── Log feeds ──────────────────────────────────────────────

    def _local_time(self, value):
        if not value:
            return ''
        tz = pytz.timezone(self.employee_id.tz or self.env.user.tz or 'UTC')
        return pytz.utc.localize(value).astimezone(tz).strftime('%I:%M %p')

    def _to_overtime_row(self):
        emp = self.employee_id
        return {
            'id': self.id,
            'employee_id': emp.id,
            'employee_name': emp.name or '',
            'emp_code': emp._payroll_id(str(emp.id)),
            'department': emp.department_id.name or '',
            'manager': emp.parent_id.name or '',
            'attendance_status': 'Present',
            'attendance_date': self.date.isoformat(),
            'in_time': self._local_time(self.first_in),
            'out_time': self._local_time(self.last_out),
            'break_duration': _fmt_minutes(self.break_minutes),
            'overtime_duration': _fmt_minutes(self.overtime_minutes),
            'total_work_hour': _fmt_minutes(self.work_minutes),
            'audit_trail': self._audit_trail(),
            'ot_hours': round(self.overtime_minutes / 60.0, 2),
            'status': dict(self._fields['status'].selection).get(self.status, self.status),
        }

    def _to_comp_off_row(self):
        emp = self.employee_id
        days = '%g Day' % self.comp_off_days if self.comp_off_days == 1 else '%g Days' % self.comp_off_days
        return {
            'id': self.id,
            'employee_id': emp.id,
            'employee_name': emp.name or '',
            'emp_code': emp._payroll_id(str(emp.id)),
            'department': emp.department_id.name or '',
            'in_time': self._local_time(self.first_in),
            'out_time': self._local_time(self.last_out),
            'work_duration': _fmt_minutes(self.work_minutes),
            'date': self.date.isoformat(),
            'leave_type': 'Comp Off',
            'comp_off_earned': days,
            'date_earned': self.date.isoformat(),
            'duration': days,
            'applied_on': self.create_date.date().isoformat() if self.create_date else self.date.isoformat(),
            'status': dict(self._fields['status'].selection).get(self.status, self.status),
            'reverted': self.status == 'reverted',
        }

    def _audit_trail(self):
        if self.decided_by_id and self.decided_on:
            return '%s by %s on %s' % (
                dict(self._fields['status'].selection).get(self.status, ''),
                self.decided_by_id.name, fields.Datetime.to_string(self.decided_on))
        return 'Auto-detected from attendance'

    @api.model
    def get_page(self, kind, month=None, search='', page=1, per_page=10):
        domain = [('kind', '=', kind)]
        if month:
            domain.append(('month', '=', month))
        if search:
            domain.append(('employee_id.name', 'ilike', search))
        total = self.search_count(domain)
        per_page = max(1, int(per_page))
        page = max(1, int(page))
        recs = self.search(domain, order='date desc, id desc', limit=per_page, offset=(page - 1) * per_page)
        build = '_to_overtime_row' if kind == 'overtime' else '_to_comp_off_row'
        return {
            'rows': [getattr(r, build)() for r in recs],
            'total': total,
            'page': page if total else 0,
            'pages': math.ceil(total / per_page) if total else 0,
        }

    def action_decide(self, new_status):
        """Approve/reject overtime or approve/revert comp-off; only undecided rows move."""
        allowed_from = {
            'approved': ('open', 'pending'),
            'rejected': ('open',),
            'credited': ('pending',),
            'reverted': ('credited', 'pending'),
        }[new_status]
        rows = self.filtered(lambda r: r.status in allowed_from)
        rows.write({'status': new_status, 'decided_by_id': self.env.user.id, 'decided_on': fields.Datetime.now()})
        return len(rows)
