from odoo import models, fields


class KredilyDeletionRequest(models.Model):
    _name = 'kredily.deletion.request'
    _description = 'Kredily Employee Deletion Request'
    _order = 'create_date desc'

    employee_ids = fields.Many2many('hr.employee', string='Employees', required=True)
    employee_names_snapshot = fields.Char(string='Employee Names (Snapshot)', required=True)
    requested_by = fields.Many2one('res.users', string='Requested By', required=True)
    request_date = fields.Datetime(string='Requested On', default=fields.Datetime.now)
    state = fields.Selection([
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    ], string='Status', default='pending', required=True)
    decided_by = fields.Many2one('res.users', string='Decided By')
    decided_date = fields.Datetime(string='Decided On')

    def _to_dict(self):
        return {
            'id': self.id,
            'employee_names': self.employee_names_snapshot,
            'employee_count': len(self.employee_ids) or self.employee_names_snapshot.count(',') + 1,
            'requested_by': self.requested_by.name or '',
            'request_date': self.request_date.strftime('%d %b %Y, %I:%M %p') if self.request_date else '',
            'state': self.state,
            'decided_by': self.decided_by.name or '',
            'decided_date': self.decided_date.strftime('%d %b %Y, %I:%M %p') if self.decided_date else '',
        }
