from datetime import date

from odoo import models, fields, api
import math

# Pay register column that holds each tab's amount.
_TAB_REGISTER_FIELD = {
    'income_tax': 'income_tax',
    'pt': 'pt',
    'pf': 'pf_employee',
    'esi': 'esi_employee',
}


class KredilyTaxOverride(models.Model):
    _name = 'kredily.tax.override'
    _description = 'Kredily Tax Override'
    _order = 'id asc'

    entry_id       = fields.Char(string='ID', readonly=True)
    payroll_id     = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id    = fields.Many2one('hr.employee', ondelete='set null')
    employee_name  = fields.Char(string='Employee Name', required=True)
    tab            = fields.Selection([
        ('income_tax', 'Income Tax'),
        ('pt',         'PT'),
        ('pf',         'PF'),
        ('esi',        'ESI'),
    ], string='Tab', default='income_tax')
    amount         = fields.Float(string='Amount', default=0.0)
    amount_ytd     = fields.Float(string='Amount YTD', default=0.0)

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if not rec.entry_id:
                rec.entry_id = f'AT{rec.employee_id.id}' if rec.employee_id else f'AT{rec.id}'
        return records

    def _to_dict(self):
        return {
            'id':            self.id,
            'entry_id':      self.employee_id._payroll_id(self.entry_id),
            'emp_id':        self.employee_id.id if self.employee_id else None,
            'emp_code':      self.employee_id._payroll_id(),
            'employee_name': self.employee_name,
            'tab':           self.tab,
            'amount':        self.amount,
            'amount_ytd':    self.amount_ytd,
        }

    @api.model
    def _rows(self, payroll, employees, tab):
        """One row per employee: the manual override if set, otherwise what the
        pay register holds for this cycle. YTD is the sum of the earlier cycles
        of the same financial year (April start)."""
        field = _TAB_REGISTER_FIELD.get(tab)
        Register = self.env['kredily.pay.register']
        overrides = {o.employee_id.id: o for o in self.search([
            ('payroll_id', '=', payroll.id), ('tab', '=', tab), ('employee_id', 'in', employees.ids)])}
        current = {r.employee_id.id: r for r in Register.search([
            ('payroll_id', '=', payroll.id), ('employee_id', 'in', employees.ids)])}
        ytd = {}
        if field and payroll.period_start:
            p = payroll.period_start
            fy_start = date(p.year if p.month >= 4 else p.year - 1, 4, 1)
            for r in Register.search([
                    ('employee_id', 'in', employees.ids),
                    ('payroll_id.period_start', '>=', fy_start),
                    ('payroll_id.period_start', '<', p)]):
                ytd[r.employee_id.id] = ytd.get(r.employee_id.id, 0.0) + (r[field] or 0.0)
        rows = []
        for emp in employees:
            ov = overrides.get(emp.id)
            reg = current.get(emp.id)
            amount = ov.amount if ov else ((reg[field] or 0.0) if reg and field else 0.0)
            rows.append({
                'id':            emp.id,
                'entry_id':      emp._payroll_id(),
                'emp_id':        emp.id,
                'emp_code':      emp._payroll_id(),
                'employee_name': emp.name,
                'tab':           tab,
                'amount':        amount,
                'amount_ytd':    ytd.get(emp.id, 0.0),
                'overridden':    bool(ov),
            })
        return rows

    @api.model
    def get_list(self, payroll_id, page=1, per_page=20, search='', tab='income_tax'):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1}
        domain = [('active', '=', True)]
        if search:
            domain += [('name', 'ilike', search)]
        Employee = self.env['hr.employee']
        total  = Employee.search_count(domain)
        offset = (page - 1) * per_page
        emps   = Employee.search(domain, order='name asc', offset=offset, limit=per_page)
        pages  = max(1, math.ceil(total / per_page)) if total else 1
        return {'rows': self._rows(payroll, emps, tab), 'total': total, 'page': page, 'pages': pages}

    @api.model
    def save_amount(self, payroll_id, employee_id, tab='income_tax', amount=None):
        """Set the manual amount for one employee in this cycle. An empty
        amount removes the override so payroll goes back to the computed value."""
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        employee = self.env['hr.employee'].browse(employee_id)
        if not payroll.exists() or not employee.exists() or not employee.active:
            return False
        rec = self.search([('payroll_id', '=', payroll_id), ('tab', '=', tab),
                           ('employee_id', '=', employee_id)], limit=1)
        if amount in (None, ''):
            rec.unlink()
        else:
            amount = max(float(amount), 0.0)
            if rec:
                rec.write({'amount': amount})
            else:
                self.create({
                    'payroll_id': payroll_id, 'employee_id': employee_id,
                    'employee_name': employee.name, 'tab': tab, 'amount': amount,
                })
        return self._rows(payroll, employee, tab)[0]

    @api.model
    def create_entry(self, payroll_id, employee_id, tab='income_tax', amount=0.0, amount_ytd=0.0):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        employee = self.env['hr.employee'].browse(employee_id)
        if not payroll.exists() or not employee.exists() or not employee.active:
            return False
        existing = self.search([
            ('payroll_id', '=', payroll_id),
            ('tab', '=', tab),
            ('employee_id', '=', employee_id),
        ], limit=1)
        if existing:
            return existing._to_dict()
        rec = self.create({
            'payroll_id': payroll_id,
            'employee_id': employee_id,
            'employee_name': employee.name,
            'tab': tab,
            'amount': amount,
            'amount_ytd': amount_ytd,
        })
        return rec._to_dict()

    @api.model
    def update_entry(self, record_id, amount, amount_ytd):
        rec = self.browse(record_id)
        if rec.exists():
            rec.write({'amount': amount, 'amount_ytd': amount_ytd})
            return rec._to_dict()
        return False

    @api.model
    def delete_entry(self, record_id):
        rec = self.browse(record_id)
        if rec.exists():
            rec.unlink()
            return True
        return False

    @api.model
    def copy_from_previous(self, payroll_id, tab='income_tax'):
        return []
