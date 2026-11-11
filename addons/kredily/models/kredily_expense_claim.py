from odoo import api, fields, models


class KredilyExpenseClaim(models.Model):
    _name = 'kredily.expense.claim'
    _description = 'Kredily Expense Claim'
    _order = 'claim_date desc, id desc'

    employee_id = fields.Many2one('hr.employee', string='Employee', required=True, ondelete='cascade')
    claim_number = fields.Char(string='Claim Number')
    category = fields.Selection([
        ('travel', 'Travel'),
        ('food', 'Food'),
        ('accommodation', 'Accommodation'),
        ('office_supplies', 'Office Supplies'),
        ('other', 'Other'),
    ], string='Category', default='other')
    category_id = fields.Many2one('kredily.expense.category', string='Expense Category', ondelete='set null')
    sub_category = fields.Char(string='Sub-category')
    merchant = fields.Char(string='Merchant')
    amount = fields.Float(string='Amount', required=True)
    claim_date = fields.Date(string='Claim Date', default=fields.Date.context_today)
    receipt = fields.Binary(string='Receipt', attachment=True)
    receipt_filename = fields.Char(string='Receipt Filename')
    notes = fields.Char(string='Notes')
    status = fields.Selection([
        ('pending', 'Pending'),
        ('on_hold', 'On Hold'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('reimbursed', 'Reimbursed'),
    ], string='Status', default='pending', required=True)
    reimbursed_date = fields.Date(string='Reimbursed Date')
    approved_date = fields.Date(string='Approved On')
    applied_date = fields.Date(string='Applied Date', default=fields.Date.context_today)
    receipt_on_file = fields.Boolean(string='Receipt On File')
    approval_stage = fields.Selection([
        ('manager', 'Awaiting Manager'),
        ('admin', 'Awaiting HR / Admin'),
    ], string='Approval Stage', default='manager')
    escalated_date = fields.Date(string='Escalated On')
    approved_by = fields.Many2one('res.users', string='Actioned By')
    action_comment = fields.Char(string='Approval / Rejection Comment')
    payout_mode = fields.Selection([
        ('payroll', 'With Payroll'),
        ('bank_transfer', 'Bank Transfer'),
        ('cash', 'Cash'),
    ], string='Payout Mode', default='payroll')

    @api.model_create_multi
    def create(self, vals_list):
        last = self.sudo().search([], order='id desc', limit=1)
        n = last.id if last else 0
        for vals in vals_list:
            if not vals.get('claim_number'):
                n += 1
                vals['claim_number'] = 'EXP-%04d' % n
        return super().create(vals_list)

    def _to_dict(self):
        status_label = dict(self._fields['status'].selection).get(self.status, self.status)
        category_label = self.category_id.name or dict(self._fields['category'].selection).get(self.category, self.category)
        return {
            'id': self.id,
            'claim_number': self.claim_number or '',
            'category': category_label,
            'merchant': self.merchant or '',
            'amount': self.amount,
            'claim_date': self.claim_date.strftime('%d %b %Y') if self.claim_date else '',
            'has_receipt': bool(self.receipt),
            'status': status_label,
            'raw_status': self.status,
            'notes': self.notes or '',
            'sub_category': self.sub_category or '',
        }

    # ── multi-level approval ───────────────────────────────
    @api.model
    def _expense_settings(self):
        icp = self.env['ir.config_parameter'].sudo()
        def flag(k):
            return icp.get_param('kredily.expense.' + k, '') == '1'
        def num(k):
            raw = icp.get_param('kredily.expense.' + k, '')
            return float(raw) if raw else None
        return {
            'multilevel': flag('multilevel'), 'skip_approval': flag('skip_approval'),
            'auto_finalize': flag('auto_finalize'), 'threshold': num('threshold'),
            'auto_escalation': flag('auto_escalation'), 'escalation_days': int(num('escalation_days') or 0),
            'restrict_manager': flag('restrict_manager'),
        }

    def _approve_step(self, user):
        """Apply one approval click by `user`. Returns an error string or None.

        With multi-level approval on, a claim goes employee -> manager -> HR/admin.
        Claims at/below the threshold (or with auto-finalize on) finish after the
        manager. Skip Approval lets an HR/admin approve straight past the manager.
        """
        self.ensure_one()
        cfg = self._expense_settings()
        today = fields.Date.context_today(self)
        final = {'status': 'approved', 'approved_date': today, 'approved_by': user.id, 'approval_stage': 'admin'}
        if not cfg['multilevel']:
            self.write(final)
            return None
        manager_user = self.employee_id.parent_id.user_id
        is_manager = bool(manager_user) and manager_user == user
        is_admin = user.has_group('hr.group_hr_manager') or user.has_group('base.group_system')
        needs_two = cfg['threshold'] is None or self.amount > cfg['threshold']
        has_manager = bool(self.employee_id.parent_id)
        if self.approval_stage == 'manager' and has_manager and not is_manager:
            if not (is_admin and cfg['skip_approval']):
                return ('%s must be approved by their manager (%s) first. '
                        'Turn on "Enable Skip Approval" to let HR approve past the manager.'
                        % (self.employee_id.name, self.employee_id.parent_id.name))
            self.write(final)
            return None
        if self.approval_stage == 'manager' and has_manager and is_manager:
            if not needs_two or cfg['auto_finalize']:
                self.write(final)
            else:
                self.write({'approval_stage': 'admin', 'approved_by': user.id})
            return None
        if not is_admin:
            return 'Only HR / Admin can give the final approval.'
        self.write(final)
        return None

    @api.model
    def _cron_escalate_claims(self):
        cfg = self._expense_settings()
        if not (cfg['multilevel'] and cfg['auto_escalation'] and cfg['escalation_days']):
            return
        today = fields.Date.context_today(self)
        limit = today - __import__('datetime').timedelta(days=cfg['escalation_days'])
        claims = self.search([('status', '=', 'pending'), ('approval_stage', '=', 'manager'),
                              ('applied_date', '<=', limit)])
        claims.write({'approval_stage': 'admin', 'escalated_date': today})
