import datetime

from odoo import models, fields, api

SUNDAY = 6


def _int(value, default=0):
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


class KredilyLeaveApplication(models.Model):
    """Self-service leave application submitted by an employee (Leaves > My
    Leave > Apply Leave), routed to their reporting manager for approval."""
    _name = 'kredily.leave.application'
    _description = 'Kredily Leave Application'
    _order = 'create_date desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade')
    leave_type = fields.Char(required=True)
    start_date = fields.Date(required=True)
    start_half = fields.Selection([
        ('first_half', 'First Half'),
        ('second_half', 'Second Half'),
    ], default='first_half', required=True)
    end_date = fields.Date(required=True)
    end_half = fields.Selection([
        ('first_half', 'First Half'),
        ('second_half', 'Second Half'),
    ], default='second_half', required=True)
    reason = fields.Text()
    status = fields.Selection([
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    ], default='pending', required=True)
    manager_id = fields.Many2one('hr.employee', string='Reporting Manager')
    actioned_by_id = fields.Many2one('hr.employee', string='Actioned By')
    total_days = fields.Float(compute='_compute_total_days', store=True)

    # ── Leave type and day counting ────────────────────────────

    @api.model
    def _rule_type_for(self, employee, leave_type_name):
        """The leave type (rule) with this name that is assigned to the employee."""
        name = (leave_type_name or '').strip().lower()
        return self.env['kredily.leave.rule.type'].search([
            ('assigned_employee_ids', 'in', employee.id), ('disabled', '=', False),
        ]).filtered(lambda r: (r.name or '').strip().lower() == name)[:1]

    @api.model
    def _count_days(self, rule_type, start, start_half, end, end_half):
        """Days of leave between two dates, with half days at either end. Sundays
        and holidays inside the leave are not counted unless the leave type says so."""
        if not start or not end or end < start:
            return 0.0
        skip_weekends = bool(rule_type) and not rule_type.weekends_count_as_leave
        holidays = set()
        if rule_type and not rule_type.holidays_between_leave:
            holidays = set(self.env['kredily.holiday'].search([
                ('date', '>=', start), ('date', '<=', end), ('holiday_type', '=', 'mandatory')]).mapped('date'))
        total = 0.0
        day = start
        while day <= end:
            weight = 1.0
            if day == start and start_half == 'second_half':
                weight -= 0.5
            if day == end and end_half == 'first_half':
                weight -= 0.5
            if not ((skip_weekends and day.weekday() == SUNDAY) or day in holidays):
                total += max(weight, 0.0)
            day += datetime.timedelta(days=1)
        return total

    @api.depends('start_date', 'end_date', 'start_half', 'end_half', 'leave_type', 'employee_id')
    def _compute_total_days(self):
        for rec in self:
            rule_type = rec._rule_type_for(rec.employee_id, rec.leave_type) if rec.employee_id else False
            rec.total_days = rec._count_days(rule_type, rec.start_date, rec.start_half, rec.end_date, rec.end_half)

    # ── Rules ──────────────────────────────────────────────────

    def _validate(self, employee, rule_type, start, start_half, end, end_half, days, exclude=None):
        """Return a message when the leave breaks the leave type's rules, else None."""
        Ledger = self.env['kredily.leave.ledger']
        today = fields.Date.context_today(self)
        if not rule_type:
            return 'This leave type is not assigned to you.'
        if end < start:
            return 'The end date cannot be before the start date.'
        if days <= 0:
            return 'The selected dates have no working days to take leave on.'
        if not rule_type.allowed_under_probation and employee.kredily_probation_status == 'pending':
            return '%s is not allowed during probation.' % rule_type.name
        if not rule_type.allowed_under_notice and employee.kredily_resignation_status == 'approved':
            return '%s is not allowed during the notice period.' % rule_type.name

        if start < today:
            if not rule_type.backdated_leaves_allowed:
                return 'Back-dated %s is not allowed.' % rule_type.name
            limit = _int(rule_type.backdated_leaves_allowed_up_to)
            if limit and (today - start).days > limit:
                return '%s can only be applied up to %d day(s) back.' % (rule_type.name, limit)
        elif start > today and not rule_type.future_dated_leaves_allowed:
            return 'Future-dated %s is not allowed.' % rule_type.name

        continuous = _int(rule_type.continuous_leaves_allowed)
        if continuous and days > continuous:
            return '%s allows at most %d continuous day(s); you asked for %g.' % (rule_type.name, continuous, days)

        others = self.search([
            ('employee_id', '=', employee.id), ('status', 'in', ('pending', 'approved')),
            ('start_date', '<=', end), ('end_date', '>=', start),
        ]) - (exclude or self.browse())
        for other in others:
            touching_start = other.end_date == start and other.end_half == 'first_half' and start_half == 'second_half'
            touching_end = other.start_date == end and other.start_half == 'second_half' and end_half == 'first_half'
            if not (touching_start or touching_end):
                return 'You already have a leave from %s to %s that overlaps these dates.' % (
                    other.start_date.strftime('%d %b'), other.end_date.strftime('%d %b'))

        month_limit = _int(rule_type.max_leaves_allowed_in_month)
        if month_limit:
            first = start.replace(day=1)
            nxt = (first.replace(day=28) + datetime.timedelta(days=4)).replace(day=1)
            taken = sum(self.search([
                ('employee_id', '=', employee.id), ('status', 'in', ('pending', 'approved')),
                ('start_date', '>=', first), ('start_date', '<', nxt),
            ]).filtered(lambda a: a.leave_type.strip().lower() == rule_type.name.strip().lower()
                        and a not in (exclude or self.browse())).mapped('total_days'))
            if taken + days > month_limit:
                return '%s allows at most %d day(s) a month; you have %g already and asked for %g.' % (
                    rule_type.name, month_limit, taken, days)

        balance = Ledger.balance(employee, rule_type, Ledger.leave_year_of(start))
        pending = sum(self.search([
            ('employee_id', '=', employee.id), ('status', '=', 'pending'),
            ('start_date', '>=', Ledger.leave_year_start(Ledger.leave_year_of(start))),
        ]).filtered(lambda a: a.leave_type.strip().lower() == rule_type.name.strip().lower()
                    and a not in (exclude or self.browse())).mapped('total_days'))
        pending_encash = sum(self.env['kredily.leave.encashment'].search([
            ('employee_id', '=', employee.id), ('rule_type_id', '=', rule_type.id),
            ('status', '=', 'pending'), ('leave_year', '=', Ledger.leave_year_of(start)),
        ]).mapped('days'))
        available = balance['remaining'] - pending - pending_encash
        allowance = _int(rule_type.negative_leaves_count) if rule_type.negative_leaves_allowed else 0
        if available - days < -allowance:
            return 'Not enough %s balance: %g available, %g requested.' % (rule_type.name, max(available, 0), days)
        return None

    # ── Actions ────────────────────────────────────────────────

    def _can_be_actioned_by(self, user):
        """HR managers and admins can action any request; a manager can action their reports'
        (and, with skip-level approval on, their reports' reports')."""
        if user.has_group('hr.group_hr_manager') or user.has_group('base.group_system'):
            return True
        approver = user.employee_id
        if not approver:
            return False
        manager = self.employee_id.parent_id
        if manager == approver:
            return True
        skip_level = self.env['ir.config_parameter'].sudo().get_param('kredily.leave_skip_level_approval') == 'True'
        return bool(skip_level and manager.parent_id == approver)

    def action_decide(self, decision):
        """Approve or reject one pending application. Returns an error string or None."""
        self.ensure_one()
        user = self.env.user
        if self.status != 'pending':
            return 'This request has already been %s.' % self.status
        if not self._can_be_actioned_by(user):
            return 'You are not allowed to action this request.'
        vals = {'status': decision, 'actioned_by_id': user.employee_id.id or False}
        if decision == 'approved':
            Ledger = self.env['kredily.leave.ledger'].sudo()
            rule_type = self._rule_type_for(self.employee_id, self.leave_type)
            error = self._validate(self.employee_id, rule_type, self.start_date, self.start_half,
                                   self.end_date, self.end_half, self.total_days, exclude=self)
            if error:
                return error
            Ledger.create({
                'employee_id': self.employee_id.id, 'rule_type_id': rule_type.id,
                'leave_year': Ledger.leave_year_of(self.start_date), 'date': self.start_date,
                'kind': 'used', 'days': -self.total_days, 'application_id': self.id,
                'note': '%s %s to %s' % (self.leave_type, self.start_date, self.end_date),
            })
        self.write(vals)
        if decision == 'approved':
            self._create_leave_approval_letter()
        return None

    def _create_leave_approval_letter(self):
        """Once a leave is approved, raise a 'Leave Approval Letter' request for the employee
        in the Letters module. One request per leave application (marker in the reason)."""
        self.ensure_one()
        Req = self.env['kredily.letter.request'].sudo()
        marker = 'Leave application #%d' % self.id
        if Req.search_count([('letter_type', '=', 'leave_approval'), ('reason', 'like', marker)]):
            return
        Req.create({
            'employee_id': self.employee_id.id,
            'letter_type': 'leave_approval',
            'reason': '%s: %s from %s to %s (%s days)' % (marker, self.leave_type, self.start_date, self.end_date, self.total_days),
        })

    def _to_dict(self):
        status_label = dict(self._fields['status'].selection).get(self.status, self.status)
        return {
            'id': self.id,
            'leave_type': self.leave_type,
            'start_date': self.start_date.strftime('%d %b %Y') if self.start_date else '',
            'end_date': self.end_date.strftime('%d %b %Y') if self.end_date else '',
            'total_days': self.total_days,
            'status': status_label,
            'reason': self.reason or '',
            'applied_on': self.create_date.strftime('%d %b %Y') if self.create_date else '',
            'start_iso': self.start_date.isoformat() if self.start_date else '',
            'end_iso': self.end_date.isoformat() if self.end_date else '',
            'status_raw': self.status,
        }

    @api.model
    def get_list(self, employee_id):
        recs = self.search([('employee_id', '=', int(employee_id))])
        return [r._to_dict() for r in recs]

    @api.model
    def apply(self, vals):
        employee = self.env['hr.employee'].browse(int(vals.get('employee_id')))
        if not employee.exists():
            return {'success': False, 'error': 'Employee not found'}
        if not vals.get('leave_type') or not vals.get('start_date') or not vals.get('end_date'):
            return {'success': False, 'error': 'Leave type, start date, and end date are required'}
        start = fields.Date.to_date(vals.get('start_date'))
        end = fields.Date.to_date(vals.get('end_date'))
        start_half = vals.get('start_half') or 'first_half'
        end_half = vals.get('end_half') or 'second_half'
        rule_type = self._rule_type_for(employee, vals.get('leave_type'))
        days = self._count_days(rule_type, start, start_half, end, end_half)
        error = self._validate(employee, rule_type, start, start_half, end, end_half, days)
        if error:
            return {'success': False, 'error': error}
        rec = self.create({
            'employee_id': employee.id,
            'leave_type': rule_type.name,
            'start_date': start,
            'start_half': start_half,
            'end_date': end,
            'end_half': end_half,
            'reason': vals.get('reason') or '',
            'manager_id': employee.parent_id.id if employee.parent_id else False,
            'status': 'pending',
        })
        return {'success': True, 'application': rec._to_dict()}
