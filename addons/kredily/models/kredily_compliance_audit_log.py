from datetime import timedelta

from odoo import models, fields, api


class KredilyComplianceAuditLog(models.Model):
    _name = 'kredily.compliance.audit.log'
    _description = 'Kredily Compliance Audit Log'
    _order = 'log_date desc, id desc'

    log_date = fields.Date(required=True)
    action = fields.Char(required=True)
    done_by = fields.Char()
    status = fields.Selection([
        ('completed', 'Completed'),
        ('failed', 'Failed'),
        ('pending', 'Pending'),
    ], default='completed')
    employee_count = fields.Integer(default=1)

    def _seed_data(self):
        if self.search_count([]):
            return
        user_name = self.env.user.name or 'Admin'
        today = fields.Date.today()
        actions = ['Assign Salary Structure', 'Calculate Monthly Salary.']
        rows = []
        for i in range(19):
            rows.append({
                'log_date': today - timedelta(days=i // 2),
                'action': actions[i % 2],
                'done_by': user_name,
                'status': 'completed',
                'employee_count': 1,
            })
        self.create(rows)

    @api.model
    def get_list(self, page=1, per_page=25, search=''):
        self._seed_data()
        domain = []
        if search:
            domain = [('action', 'ilike', search)]

        total = self.search_count(domain)
        offset = (max(1, int(page)) - 1) * int(per_page)
        recs = self.search(domain, offset=offset, limit=int(per_page))

        status_labels = dict(self._fields['status'].selection)
        rows = [{
            'id': r.id,
            'date_label': r.log_date.strftime('%-d %b %Y') if r.log_date else '',
            'action': r.action,
            'done_by': r.done_by or '',
            'status': r.status,
            'status_label': status_labels.get(r.status, ''),
            'employee_count': r.employee_count,
        } for r in recs]
        return {'rows': rows, 'total': total}
