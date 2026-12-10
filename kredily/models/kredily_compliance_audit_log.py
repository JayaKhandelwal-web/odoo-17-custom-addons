import logging

from odoo import models, fields, api

_logger = logging.getLogger(__name__)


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

    @api.model
    def record(self, action, employee_count=1, status='completed'):
        """Write one audit entry. Never lets a logging failure break the action being logged."""
        try:
            with self.env.cr.savepoint():
                self.sudo().create({
                    'log_date': fields.Date.context_today(self),
                    'action': action,
                    'done_by': self.env.user.name or '',
                    'status': status,
                    'employee_count': employee_count,
                })
        except Exception:
            _logger.exception('Failed to write compliance audit entry: %s', action)

    @api.model
    def get_list(self, page=1, per_page=25, search=''):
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
