from odoo import api, fields, models


def _num(value, default=0.0):
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


class KredilyLeaveEncashment(models.Model):
    """A request to turn unused leave into pay. Approval takes the days off the
    balance; the pay itself is not calculated here."""
    _name = 'kredily.leave.encashment'
    _description = 'Kredily Leave Encashment Request'
    _order = 'create_date desc, id desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    rule_type_id = fields.Many2one('kredily.leave.rule.type', required=True, ondelete='cascade')
    leave_year = fields.Integer(required=True, index=True)
    days = fields.Float(required=True)
    reason = fields.Char()
    status = fields.Selection([
        ('pending', 'Pending'), ('approved', 'Approved'), ('rejected', 'Rejected'),
    ], default='pending', required=True, index=True)
    actioned_by_id = fields.Many2one('hr.employee', string='Actioned By')
    decided_on = fields.Date(help='Day the request was approved/rejected; an approved request is paid in the payroll whose cycle contains this day.')

    # ── Rules ──────────────────────────────────────────────────

    @api.model
    def _validate(self, employee, rule_type, days, leave_year, exclude=None):
        """Return a message when the request breaks the leave type's rules, else None."""
        Ledger = self.env['kredily.leave.ledger']
        Application = self.env['kredily.leave.application']
        if not rule_type:
            return 'This leave type is not assigned to you.'
        if not rule_type.leave_encash_enabled:
            return '%s cannot be encashed.' % rule_type.name
        if days <= 0 or (days * 2) % 1:
            return 'Enter the days to encash in steps of half a day.'
        cap = _num(rule_type.max_leaves_encashable)
        if cap <= 0:
            return 'No days of %s can be encashed. Set "Max. Leaves Encashable" on the leave type.' % rule_type.name
        others = self.search([
            ('employee_id', '=', employee.id), ('rule_type_id', '=', rule_type.id),
            ('leave_year', '=', leave_year), ('status', 'in', ('pending', 'approved')),
        ]) - (exclude or self.browse())
        already = sum(others.mapped('days'))
        if already + days > cap:
            return 'At most %g day(s) of %s can be encashed in a leave year; %g already requested or encashed.' % (
                cap, rule_type.name, already)
        balance = Ledger.balance(employee, rule_type, leave_year)
        pending_leave = sum(Application.search([
            ('employee_id', '=', employee.id), ('status', '=', 'pending'),
            ('start_date', '>=', Ledger.leave_year_start(leave_year)),
        ]).filtered(lambda a: a.leave_type.strip().lower() == rule_type.name.strip().lower()).mapped('total_days'))
        pending_encash = sum(others.filtered(lambda r: r.status == 'pending').mapped('days'))
        available = balance['remaining'] - pending_leave - pending_encash
        if days > available:
            return 'Not enough %s balance: %g available, %g requested.' % (rule_type.name, max(available, 0), days)
        return None

    @api.model
    def apply(self, employee, rule_type, days, reason=''):
        Ledger = self.env['kredily.leave.ledger']
        days = _num(days)
        leave_year = Ledger.leave_year_of(fields.Date.context_today(self))
        error = self._validate(employee, rule_type, days, leave_year)
        if error:
            return {'success': False, 'error': error}
        rec = self.create({
            'employee_id': employee.id, 'rule_type_id': rule_type.id, 'leave_year': leave_year,
            'days': days, 'reason': (reason or '').strip()[:250],
        })
        return {'success': True, 'id': rec.id}

    # ── Actions ────────────────────────────────────────────────

    def _can_be_actioned_by(self, user):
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
        """Approve or reject one pending request. Returns an error string or None."""
        self.ensure_one()
        user = self.env.user
        if self.status != 'pending':
            return 'This request has already been %s.' % self.status
        if not self._can_be_actioned_by(user):
            return 'You are not allowed to action this request.'
        if decision == 'approved':
            error = self._validate(self.employee_id, self.rule_type_id, self.days, self.leave_year, exclude=self)
            if error:
                return error
            Ledger = self.env['kredily.leave.ledger'].sudo()
            Ledger.create({
                'employee_id': self.employee_id.id, 'rule_type_id': self.rule_type_id.id,
                'leave_year': self.leave_year, 'date': fields.Date.context_today(self),
                'kind': 'encashment', 'days': -self.days,
                'note': 'Encashed %g day(s) of %s' % (self.days, self.rule_type_id.name),
            })
        self.write({'status': decision, 'actioned_by_id': user.employee_id.id or False,
                    'decided_on': fields.Date.context_today(self)})
        return None

    def _to_dict(self):
        return {
            'id': self.id,
            'code': 'EN%04d' % self.id,
            'employee_name': self.employee_id.name or '',
            'leave_type': self.rule_type_id.name,
            'days': self.days,
            'reason': self.reason or '-',
            'status': self.status,
            'status_label': dict(self._fields['status'].selection).get(self.status, self.status),
            'actioned_by': self.actioned_by_id.name or '-',
        }
