import json

from odoo import fields, models


class KredilyRoster(models.Model):
    _name = 'kredily.roster'
    _description = 'Kredily Rotational Shift Roster'
    _order = 'id asc'

    name = fields.Char(required=True, default='New Roster')
    effective_date = fields.Date()
    shifts_json = fields.Text(default='[]')
    employee_ids = fields.Many2many('hr.employee', 'kredily_roster_employee_rel', 'roster_id', 'employee_id')

    def _to_dict(self):
        self.ensure_one()
        try:
            shifts = json.loads(self.shifts_json or '[]')
        except ValueError:
            shifts = []
        colors = ['#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5']
        emps = []
        for e in self.employee_ids:
            parts = (e.name or '').strip().split()
            initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper() if parts else 'U'
            emps.append({
                'id': e.id, 'emp_code': e.kredily_employee_code or '', 'name': e.name,
                'avatar': initials, 'avatar_color': colors[e.id % len(colors)],
                'department': e.department_id.name if e.department_id else '',
                'manager': e.parent_id.name if e.parent_id else '',
            })
        return {
            'id': self.id, 'name': self.name,
            'effectiveDate': self.effective_date.strftime('%Y-%m-%d') if self.effective_date else '',
            'shiftRows': shifts, 'assignedEmployees': emps, 'employeeCount': len(emps),
        }
