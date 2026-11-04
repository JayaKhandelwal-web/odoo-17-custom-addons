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
            'emp_code': r.employee_id._payroll_id(),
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

    items = fields.Text(string='Declared Amounts (JSON)')
    submitted_on = fields.Datetime()

    SECTIONS = [
        ('hra', 'HRA'),
        ('house_property', 'Income/Loss from House Property'),
        ('prev_employer', 'Income From Previous Employer'),
        ('lta', 'LTA'),
        ('reimbursements', 'Reimbursements'),
        ('sec_80c', 'Section 80C'),
        ('sec_80d', 'Section 80D'),
        ('nps', 'NPS - Section 80CCD(1B)'),
    ]

    @api.model
    def form12bb_rows(self, financial_year, search=''):
        """Form 12BB: what each employee declared for the year (submitted ones only)."""
        import json as _json
        fy = str(financial_year or '').replace(' ', '')
        variants = [fy, fy.replace('-', ' - ')]
        domain = [('financial_year', 'in', variants), ('employee_id.active', '=', True)]
        if search:
            domain.append(('employee_name', 'ilike', search))
        rows = []
        for r in self.search(domain, order='employee_name'):
            try:
                items = _json.loads(r.items or '{}')
            except ValueError:
                items = {}
            rows.append({
                'id': r.id,
                'emp_code': r.employee_id._payroll_id(),
                'name': r.employee_name,
                'regime': dict(self._fields['regime'].selection).get(r.regime, ''),
                'status': dict(self._fields['status'].selection).get(r.status, ''),
                'submitted': r.status in ('submitted', 'approved'),
                'hra': float(items.get('hra') or 0),
                'lta': float(items.get('lta') or 0),
                'house_property': float(items.get('house_property') or 0),
                'sec_80c': float(items.get('sec_80c') or 0),
                'sec_80d': float(items.get('sec_80d') or 0),
                'nps': float(items.get('nps') or 0),
                'prev_employer': float(items.get('prev_employer') or 0),
            })
        return rows

    @api.model
    def fy_of(self, day=None):
        import datetime as _dt
        day = day or _dt.date.today()
        y = day.year if day.month >= 4 else day.year - 1
        return '%d-%d' % (y, y + 1)

    @api.model
    def window_info(self, employee, today=None):
        """Whether `employee` may declare/submit proofs today, from the
        Declaration Settings (window on/off, monthly or yearly window,
        employees it applies to and the cut-off date)."""
        import datetime as _dt
        today = today or _dt.date.today()
        s = self.env['kredily.payroll.settings'].get_settings()
        if not s.get('decl_window_enabled'):
            return {'open': False, 'message': 'The declaration window is closed.'}
        if not s.get('decl_apply_all') and employee.id not in (s.get('decl_employee_ids') or []):
            return {'open': False, 'message': 'The declaration window is not enabled for you.'}

        month_names = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
                       'august', 'september', 'october', 'november', 'december']
        fy_start = today.year if today.month >= 4 else today.year - 1
        cut_month = month_names.index((s.get('decl_cutoff_month') or 'January').lower()) + 1
        cut_year = fy_start if cut_month >= 4 else fy_start + 1
        try:
            cutoff = _dt.date(cut_year, cut_month, max(int(s.get('decl_cutoff_day') or 1), 1))
        except ValueError:
            cutoff = _dt.date(cut_year, cut_month, 28)
        fy_end = _dt.date(fy_start + 1, 3, 31)
        if cutoff < today <= fy_end:
            return {'open': False,
                    'message': 'The cut-off date (%s) for this financial year has passed.' % cutoff.strftime('%d %b %Y')}

        if (s.get('decl_window_type') or 'monthly') == 'yearly':
            f, t = s.get('decl_yearly_from'), s.get('decl_yearly_to')
            if not (f and t):
                return {'open': False, 'message': 'The yearly declaration window has not been scheduled.'}
            if not (f <= today.isoformat() <= t):
                return {'open': False, 'message': 'The declaration window is open from %s to %s.' % (f, t)}
            return {'open': True, 'message': 'Declaration window is open until %s.' % t}

        try:
            d_from, d_to = int(s.get('decl_month_from') or 1), int(s.get('decl_month_to') or 1)
        except ValueError:
            d_from, d_to = 1, 1
        inside = (d_from <= today.day <= d_to) if d_from <= d_to else (today.day >= d_from or today.day <= d_to)
        if not inside:
            return {'open': False,
                    'message': 'The declaration window is open from day %d to day %d of every month.' % (d_from, d_to)}
        return {'open': True, 'message': 'Declaration window is open until day %d of this month.' % d_to}

    @api.model
    def _employee_record(self, employee, fy):
        rec = self.search([('employee_id', '=', employee.id), ('financial_year', '=', fy)], limit=1)
        if not rec:
            rec = self.create({
                'employee_id': employee.id, 'employee_name': employee.name or '',
                'avatar_initials': _initials(employee.name),
                'avatar_color': _COLORS[employee.id % len(_COLORS)],
                'financial_year': fy, 'regime': 'new', 'status': 'pending'})
        return rec

    @api.model
    def employee_view(self, employee):
        import json as _json
        fy = self.fy_of()
        rec = self._employee_record(employee, fy)
        try:
            items = _json.loads(rec.items or '{}')
        except ValueError:
            items = {}
        return {
            'fy': fy, 'regime': rec.regime, 'status': rec.status,
            'status_label': dict(self._fields['status'].selection).get(rec.status, ''),
            'window': self.window_info(employee),
            'sections': [{'key': k, 'label': l, 'amount': float(items.get(k) or 0)} for k, l in self.SECTIONS],
        }

    @api.model
    def employee_submit(self, employee, regime, items):
        import json as _json
        from odoo.exceptions import UserError
        win = self.window_info(employee)
        if not win['open']:
            raise UserError(win['message'])
        if regime not in ('old', 'new'):
            raise UserError('Choose the old or the new tax regime.')
        clean = {}
        for k, _l in self.SECTIONS:
            try:
                v = float((items or {}).get(k) or 0)
            except (TypeError, ValueError):
                raise UserError('Enter a valid amount for %s.' % dict(self.SECTIONS)[k])
            if v < 0:
                raise UserError('Amounts cannot be negative.')
            clean[k] = v
        if regime == 'new' and any(clean[k] for k in ('hra', 'sec_80c', 'sec_80d', 'nps', 'house_property')):
            raise UserError('HRA, 80C, 80D, NPS and house property are not allowed under the new regime.')
        rec = self._employee_record(employee, self.fy_of())
        rec.write({'regime': regime, 'items': _json.dumps(clean), 'status': 'submitted',
                   'submitted_on': fields.Datetime.now()})
        return self.employee_view(employee)
