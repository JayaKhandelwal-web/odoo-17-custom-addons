from odoo import models, fields, api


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

    @api.depends('start_date', 'end_date', 'start_half', 'end_half')
    def _compute_total_days(self):
        for rec in self:
            if rec.start_date and rec.end_date and rec.end_date >= rec.start_date:
                days = (rec.end_date - rec.start_date).days + 1
                if rec.start_half == 'second_half':
                    days -= 0.5
                if rec.end_half == 'first_half':
                    days -= 0.5
                rec.total_days = max(days, 0)
            else:
                rec.total_days = 0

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
        rec = self.create({
            'employee_id': employee.id,
            'leave_type': vals.get('leave_type'),
            'start_date': vals.get('start_date'),
            'start_half': vals.get('start_half') or 'first_half',
            'end_date': vals.get('end_date'),
            'end_half': vals.get('end_half') or 'second_half',
            'reason': vals.get('reason') or '',
            'manager_id': employee.parent_id.id if employee.parent_id else False,
            'status': 'pending',
        })
        return {'success': True, 'application': rec._to_dict()}
