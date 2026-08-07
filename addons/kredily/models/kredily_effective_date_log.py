from odoo import api, fields, models


class KredilyEffectiveDateLog(models.Model):
    """Consolidated, auto-synced log of every 'effective date' in the system:
    salary revisions (hr.contract.date_start), designation changes
    (tracked automatically by Odoo on hr.employee.job_id), and employee
    lifecycle events (kredily.deletion.request). Kept up to date by the
    'Kredily: Sync Effective Dates' ir.cron — no manual step required.
    """
    _name = 'kredily.effective.date.log'
    _description = 'Kredily Effective Date Log'
    _order = 'effective_date desc, id desc'

    employee_id = fields.Many2one('hr.employee', string='Employee', ondelete='cascade')
    category = fields.Selection([
        ('salary_revision', 'Salary Revision'),
        ('designation_change', 'Designation Change'),
        ('employee_lifecycle', 'Employee Lifecycle'),
        ('policy_assignment', 'Policy Assignment'),
    ], string='Category', required=True)
    description = fields.Char(string='Description')
    effective_date = fields.Date(string='Effective Date')
    source_model = fields.Char(string='Source Model')
    source_res_id = fields.Integer(string='Source Record ID')
    synced_at = fields.Datetime(string='Last Synced', default=fields.Datetime.now)

    @api.model
    def _upsert(self, source_model, source_res_id, category, employee_id, vals):
        existing = self.search([
            ('source_model', '=', source_model),
            ('source_res_id', '=', source_res_id),
            ('category', '=', category),
            ('employee_id', '=', employee_id),
        ], limit=1)
        vals = dict(vals, employee_id=employee_id, synced_at=fields.Datetime.now())
        if existing:
            existing.write(vals)
        else:
            self.create(dict(vals, source_model=source_model, source_res_id=source_res_id, category=category))

    # ── Sources ────────────────────────────────────────────────

    @api.model
    def _sync_salary_revisions(self):
        """Wage/CTC effective dates from every employee contract."""
        contracts = self.env['hr.contract'].search([('date_start', '!=', False)])
        for c in contracts:
            self._upsert('hr.contract', c.id, 'salary_revision', c.employee_id.id, {
                'description': 'Wage %.2f effective from contract' % (c.wage or 0.0),
                'effective_date': c.date_start,
            })

    @api.model
    def _sync_designation_changes(self):
        """Designation/role change dates, sourced from Odoo's built-in field
        tracking on hr.employee.job_id (tracking=True in core hr module)."""
        field = self.env['ir.model.fields'].search(
            [('model', '=', 'hr.employee'), ('name', '=', 'job_id')], limit=1)
        if not field:
            return
        trackings = self.env['mail.tracking.value'].search([('field_id', '=', field.id)])
        for tv in trackings:
            msg = tv.mail_message_id
            if not msg or msg.model != 'hr.employee' or not msg.res_id:
                continue
            eff_dt = msg.date or msg.create_date
            self._upsert('mail.tracking.value', tv.id, 'designation_change', msg.res_id, {
                'description': 'Designation changed to %s' % (tv.new_value_char or ''),
                'effective_date': eff_dt.date() if eff_dt else False,
            })

    @api.model
    def _sync_employee_lifecycle(self):
        """Exit/offboarding effective dates from approved deletion requests."""
        requests = self.env['kredily.deletion.request'].search(
            [('state', '=', 'approved'), ('decided_date', '!=', False)])
        for req in requests:
            for emp in req.employee_ids:
                self._upsert('kredily.deletion.request', req.id, 'employee_lifecycle', emp.id, {
                    'description': 'Employee exit approved',
                    'effective_date': req.decided_date.date(),
                })

    # Note: 'policy_assignment' has no source yet — kredily.company.policy is a
    # plain document upload with no per-employee assignment or effective-date
    # field in this codebase today, so there is nothing to sync from until
    # that model gains an assignment concept.

    @api.model
    def cron_sync_effective_dates(self):
        self._sync_salary_revisions()
        self._sync_designation_changes()
        self._sync_employee_lifecycle()
        return True

    @api.model
    def get_list(self, page=1, per_page=50, category=None, search=''):
        domain = []
        if category:
            domain.append(('category', '=', category))
        if search:
            domain.append(('employee_id.name', 'ilike', search))
        page = max(1, int(page))
        per_page = int(per_page)
        total = self.search_count(domain)
        recs = self.search(domain, limit=per_page, offset=(page - 1) * per_page)
        rows = [{
            'id': r.id,
            'employee': r.employee_id.name or '',
            'category': r.category,
            'description': r.description or '',
            'effective_date': r.effective_date.strftime('%Y-%m-%d') if r.effective_date else '',
            'synced_at': r.synced_at.strftime('%Y-%m-%d %H:%M') if r.synced_at else '',
        } for r in recs]
        return {'rows': rows, 'total': total, 'page': page}
