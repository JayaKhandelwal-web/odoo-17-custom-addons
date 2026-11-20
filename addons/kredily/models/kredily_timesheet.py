from datetime import timedelta

from odoo import api, fields, models


class KredilyTimesheetEntry(models.Model):
    """One logged block of time for an employee (Timesheet MVP)."""
    _name = 'kredily.timesheet.entry'
    _description = 'Kredily Timesheet Entry'
    _order = 'work_date desc, start_time desc, id desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    work_date = fields.Date(required=True, default=fields.Date.context_today, index=True)
    project = fields.Char(string='Project', default='Acme')
    task = fields.Char(string='Task', default='Development')
    description = fields.Char(string='Description')
    tags = fields.Char(string='Tags')
    start_time = fields.Float(string='Start (hours)')
    end_time = fields.Float(string='End (hours)')
    hours = fields.Float(string='Hours', compute='_compute_hours', store=True)
    status = fields.Selection([
        ('draft', 'Draft'),
        ('submitted', 'Submitted'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    ], default='draft', required=True, index=True)

    @api.depends('start_time', 'end_time')
    def _compute_hours(self):
        for rec in self:
            rec.hours = max((rec.end_time or 0.0) - (rec.start_time or 0.0), 0.0)

    def _to_dict(self):
        self.ensure_one()
        return {
            'id': self.id,
            'date': fields.Date.to_string(self.work_date),
            'project': self.project or '',
            'task': self.task or '',
            'description': self.description or '',
            'tags': self.tags or '',
            'hours': round(self.hours, 2),
            'status': self.status,
            'status_label': dict(self._fields['status'].selection).get(self.status, self.status),
            'employee': self.employee_id.name or '',
        }

    @api.model
    def week_bounds(self, anchor):
        """Monday..Sunday containing `anchor` (a date)."""
        start = anchor - timedelta(days=anchor.weekday())
        return start, start + timedelta(days=6)
