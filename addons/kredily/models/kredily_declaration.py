import math

from odoo import models, fields, api

_COLORS = [
    '#4f46e5', '#16a34a', '#dc2626', '#2563eb', '#0891b2',
    '#7c3aed', '#d97706', '#059669', '#db2777', '#ea580c',
]


def _initials(name):
    parts = (name or '').split()
    return ''.join(p[0].upper() for p in parts[:2]) if parts else '??'


class KredilyDeclaration(models.Model):
    _name = 'kredily.declaration'
    _description = 'Kredily Tax Declaration'
    _order = 'id asc'

    employee_id = fields.Many2one('hr.employee', ondelete='cascade', required=True)
    employee_name = fields.Char()
    avatar_initials = fields.Char()
    avatar_color = fields.Char()
    financial_year = fields.Char(required=True)
    regime = fields.Selection([
        ('old', 'Old Regime'),
        ('new', 'New Regime'),
    ], default='old')
    status = fields.Selection([
        ('pending', 'Pending'),
        ('submitted', 'Submitted'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    ], default='submitted')

    def _seed_data(self, financial_year):
        seen = set(self.search([('financial_year', '=', financial_year)]).mapped('employee_id').ids)
        employees = self.env['hr.employee'].search([('active', '=', True)], order='id asc')
        for emp in employees:
            if emp.id in seen:
                continue
            seen.add(emp.id)
            self.create({
                'employee_id': emp.id,
                'employee_name': emp.name or '',
                'avatar_initials': _initials(emp.name),
                'avatar_color': _COLORS[emp.id % len(_COLORS)],
                'financial_year': financial_year,
                'regime': 'old',
                'status': 'submitted',
            })

    @api.model
    def get_list(self, financial_year, page=1, per_page=20, search=''):
        self._seed_data(financial_year)

        domain = [('financial_year', '=', financial_year), ('employee_id.active', '=', True)]
        if search:
            domain += [('employee_name', 'ilike', search)]

        total = self.search_count(domain)
        offset = (max(1, int(page)) - 1) * int(per_page)
        recs = self.search(domain, offset=offset, limit=int(per_page))
        pages = max(1, math.ceil(total / int(per_page))) if total else 1

        regime_labels = dict(self._fields['regime'].selection)
        status_labels = dict(self._fields['status'].selection)
        rows = [{
            'id': r.id,
            'emp_id': r.employee_id.id if r.employee_id else None,
            'emp_code': r.employee_id.kredily_employee_code if r.employee_id else '',
            'employee_name': r.employee_name,
            'avatar_initials': r.avatar_initials,
            'avatar_color': r.avatar_color,
            'regime': r.regime,
            'regime_label': regime_labels.get(r.regime, ''),
            'status': r.status,
            'status_label': status_labels.get(r.status, ''),
        } for r in recs]
        return {'rows': rows, 'total': total, 'page': page, 'pages': pages}

    @api.model
    def set_status(self, decl_id, status):
        rec = self.browse(int(decl_id))
        if rec.exists() and status in dict(rec._fields['status'].selection):
            rec.status = status
            return {'success': True, 'status': status}
        return {'success': False}
