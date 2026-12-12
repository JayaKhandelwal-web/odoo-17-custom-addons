from odoo import models, fields, api
import math
from datetime import date as _date

_COLORS = [
    '#4f46e5', '#16a34a', '#dc2626', '#2563eb', '#0891b2',
    '#7c3aed', '#d97706', '#059669', '#db2777', '#ea580c',
]


def _initials(name):
    parts = (name or '').split()
    return ''.join(p[0].upper() for p in parts[:2]) if parts else '??'


def _pct(old, new):
    if not old:
        return 0.0
    return round((new - old) / old * 100, 2)


class KredilySalaryRevision(models.Model):
    _name = 'kredily.salary.revision'
    _description = 'Kredily Salary Revision'
    _order = 'id asc'

    entry_id       = fields.Char()
    payroll_id     = fields.Many2one('kredily.payroll', ondelete='cascade')
    employee_id    = fields.Many2one('hr.employee', ondelete='set null')
    employee_name  = fields.Char()
    avatar_initials = fields.Char()
    avatar_color   = fields.Char()
    old_ctc        = fields.Float()
    new_ctc        = fields.Float()
    changes_pct    = fields.Float()
    effective_date = fields.Char()

    # ── seeding ────────────────────────────────────────────────
    def _seed_data(self, payroll):
        """Only create rows for employees that have a contract with wage > 0."""
        period_label = payroll.period_start.strftime('%d/%m/%Y') if payroll.period_start else (payroll.name or '')
        try:
            contracts = self.env['hr.contract'].search(
                [('state', 'in', ['open', 'pending', 'draft']), ('wage', '>', 0)],
                order='employee_id asc',
            )
        except Exception:
            contracts = self.env['hr.contract']

        seen = set(self.search([('payroll_id', '=', payroll.id)]).mapped('employee_id').ids)
        for c in contracts:
            emp = c.employee_id
            if not emp or emp.id in seen:
                continue
            seen.add(emp.id)
            wage = c.wage
            self.create({
                'payroll_id':      payroll.id,
                'employee_id':     emp.id,
                'entry_id':        f'AT{emp.id}',
                'employee_name':   emp.name or '',
                'avatar_initials': _initials(emp.name),
                'avatar_color':    _COLORS[emp.id % len(_COLORS)],
                'old_ctc':         wage,
                'new_ctc':         wage,
                'changes_pct':     0.0,
                'effective_date':  period_label,
            })

    # ── public API ─────────────────────────────────────────────
    @api.model
    def get_list(self, payroll_id, page=1, per_page=20, search=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1}

        self._seed_data(payroll)

        domain = [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]
        if search:
            domain += [('employee_name', 'ilike', search)]

        total  = self.search_count(domain)
        offset = (page - 1) * per_page
        recs   = self.search(domain, offset=offset, limit=per_page)
        pages  = max(1, math.ceil(total / per_page)) if total else 1

        rows = [{
            'id':             r.id,
            'entry_id':       r.employee_id._payroll_id(r.entry_id),
            'emp_id':         r.employee_id.id if r.employee_id else None,
            'emp_code':       r.employee_id._payroll_id(),
            'employee_name':  r.employee_name,
            'avatar_initials': r.avatar_initials,
            'avatar_color':   r.avatar_color,
            'old_ctc':        r.old_ctc,
            'new_ctc':        r.new_ctc,
            'changes_pct':    r.changes_pct,
            'effective_date': r.effective_date,
        } for r in recs]
        return {'rows': rows, 'total': total, 'page': page, 'pages': pages}


class KredilyWageInput(models.Model):
    _name = 'kredily.wage.input'
    _description = 'Kredily Wage Based Input'
    _order = 'id asc'

    payroll_id = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id = fields.Many2one('hr.employee', ondelete='set null')
    entry_id = fields.Char(string='ID')
    employee_name = fields.Char()
    avatar_initials = fields.Char()
    avatar_color = fields.Char()
    tab = fields.Selection([
        ('hourly_wage', 'Hourly Wage'),
        ('daily_wage', 'Daily Wage'),
        ('job_based_wage', 'Job Based Wage'),
    ], default='hourly_wage', required=True)
    wage_amount = fields.Float(string='Wage Amount', default=0.0)
    hours_or_days = fields.Float(string='Hours / Days Worked', default=0.0)
    overtime_amount = fields.Float(string='Overtime Amount', default=0.0)
    overtime_hours = fields.Float(string='Overtime Hours', default=0.0)

    def _seed_data(self, payroll, tab):
        employees = self.env['hr.employee'].search([], order='id asc')
        for emp in employees:
            self.create({
                'payroll_id': payroll.id,
                'employee_id': emp.id,
                'entry_id': f'AT{emp.id}',
                'employee_name': emp.name or '',
                'avatar_initials': _initials(emp.name),
                'avatar_color': _COLORS[emp.id % len(_COLORS)],
                'tab': tab,
                'wage_amount': 0.0,
                'hours_or_days': 0.0,
                'overtime_amount': 0.0,
                'overtime_hours': 0.0,
            })

    def _to_dict(self):
        return {
            'id': self.id,
            'entry_id': self.employee_id._payroll_id(self.entry_id),
            'emp_id': self.employee_id.id if self.employee_id else None,
            'emp_code': self.employee_id._payroll_id(),
            'employee_name': self.employee_name,
            'avatar_initials': self.avatar_initials,
            'avatar_color': self.avatar_color,
            'wage_amount': self.wage_amount,
            'hours_or_days': self.hours_or_days,
            'overtime_amount': self.overtime_amount,
            'overtime_hours': self.overtime_hours,
        }

    # A wage-input tab lists the employees whose current salary structure is of
    # that wage type (e.g. a structure named "Hourly Wage" -> Hourly Wage tab).
    _TAB_KEYWORD = {'hourly_wage': 'hourly', 'daily_wage': 'daily', 'job_based_wage': 'job'}

    @api.model
    def _eligible_employees(self, tab):
        keyword = self._TAB_KEYWORD.get(tab)
        if not keyword:
            return self.env['hr.employee']
        Contract = self.env['hr.contract']
        emp_ids = set()
        for c in Contract.search([('state', 'not in', ['cancel']),
                                  ('kredily_struct_id.name', 'ilike', keyword)]):
            latest = Contract.search(
                [('employee_id', '=', c.employee_id.id), ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)
            if latest.kredily_struct_id and keyword in (latest.kredily_struct_id.name or '').lower():
                emp_ids.add(c.employee_id.id)
        return self.env['hr.employee'].browse(list(emp_ids)).filtered('active')

    @api.model
    def _sync_rows(self, payroll_id, tab):
        """Make sure every eligible employee has an input row for this cycle."""
        eligible = self._eligible_employees(tab)
        existing = set(self.search([('payroll_id', '=', payroll_id), ('tab', '=', tab)])
                       .mapped('employee_id').ids)
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        for emp in eligible.filtered(lambda e: e.id not in existing):
            self.create({
                'payroll_id': payroll.id,
                'employee_id': emp.id,
                'entry_id': f'AT{emp.id}',
                'employee_name': emp.name or '',
                'avatar_initials': _initials(emp.name),
                'avatar_color': _COLORS[emp.id % len(_COLORS)],
                'tab': tab,
            })
        return eligible

    @api.model
    def get_list(self, payroll_id, tab='hourly_wage', page=1, per_page=20, search=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1}
        eligible = self._sync_rows(payroll_id, tab)
        domain = [('payroll_id', '=', payroll_id), ('tab', '=', tab),
                  ('employee_id', 'in', eligible.ids)]
        if search:
            domain += ['|', '|', ('employee_name', 'ilike', search),
                       ('entry_id', 'ilike', search),
                       ('employee_id.kredily_employee_code', 'ilike', search)]
        total = self.search_count(domain)
        offset = (page - 1) * per_page
        records = self.search(domain, offset=offset, limit=per_page)
        pages = max(1, math.ceil(total / per_page)) if total else 1
        return {
            'rows': [r._to_dict() for r in records],
            'total': total,
            'page': page,
            'pages': pages,
        }

    @api.model
    def update_entry(self, record_id, wage_amount, hours_or_days, overtime_amount, overtime_hours):
        rec = self.browse(record_id)
        if not rec.exists():
            return False
        rec.write({
            'wage_amount': wage_amount,
            'hours_or_days': hours_or_days,
            'overtime_amount': overtime_amount,
            'overtime_hours': overtime_hours,
        })
        return rec._to_dict()

    @api.model
    def delete_entry(self, record_id):
        rec = self.browse(record_id)
        if rec.exists():
            rec.unlink()
        return True

    @api.model
    def copy_from_previous(self, payroll_id, tab):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return False
        ps = payroll.period_start
        prev_start = _date(ps.year - 1, 12, 1) if ps.month == 1 else _date(ps.year, ps.month - 1, 1)
        prev_payroll = self.env['kredily.payroll'].search([('period_start', '=', prev_start)], limit=1)
        if not prev_payroll:
            return False
        prev_records = self.search([('payroll_id', '=', prev_payroll.id), ('tab', '=', tab)])
        current_by_emp = {
            r.employee_id.id: r
            for r in self.search([('payroll_id', '=', payroll_id), ('tab', '=', tab)])
            if r.employee_id
        }
        for pr in prev_records:
            if pr.employee_id and pr.employee_id.id in current_by_emp:
                current_by_emp[pr.employee_id.id].write({
                    'wage_amount': pr.wage_amount,
                    'hours_or_days': pr.hours_or_days,
                    'overtime_amount': pr.overtime_amount,
                    'overtime_hours': pr.overtime_hours,
                })
        return True

    @api.model
    def import_rows(self, payroll_id, tab, rows):
        """Bulk update from an imported sheet. Each row: {id, employee, wage_amount,
        hours_or_days, overtime_amount, overtime_hours}; matched by ID (AT..) or name."""
        eligible = self._sync_rows(payroll_id, tab)
        records = self.search([('payroll_id', '=', payroll_id), ('tab', '=', tab),
                               ('employee_id', 'in', eligible.ids)])
        by_key = {}
        for r in records:
            by_key[(r.entry_id or '').strip().lower()] = r
            by_key[(r.employee_id._payroll_id() or '').strip().lower()] = r
            by_key[(r.employee_name or '').strip().lower()] = r
        updated, skipped = 0, []

        def _num(v):
            try:
                return float(str(v).replace(',', '').replace('\u20b9', '').strip() or 0)
            except ValueError:
                return 0.0

        for row in rows or []:
            rec = (by_key.get(str(row.get('id') or '').strip().lower())
                   or by_key.get(str(row.get('employee') or '').strip().lower()))
            if not rec:
                skipped.append(row.get('id') or row.get('employee') or '?')
                continue
            rec.write({
                'wage_amount': _num(row.get('wage_amount')),
                'hours_or_days': _num(row.get('hours_or_days')),
                'overtime_amount': _num(row.get('overtime_amount')),
                'overtime_hours': _num(row.get('overtime_hours')),
            })
            updated += 1
        return {'updated': updated, 'skipped': skipped}
