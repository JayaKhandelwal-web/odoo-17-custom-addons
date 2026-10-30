from odoo import models, fields, api
import math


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
            'entry_id':      self.entry_id,
            'emp_id':        self.employee_id.id if self.employee_id else None,
            'emp_code':      self.employee_id.kredily_employee_code if self.employee_id else '',
            'employee_name': self.employee_name,
            'tab':           self.tab,
            'amount':        self.amount,
            'amount_ytd':    self.amount_ytd,
        }

    @api.model
    def get_list(self, payroll_id, page=1, per_page=20, search='', tab='income_tax'):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1}
        domain = [('payroll_id', '=', payroll_id), ('tab', '=', tab), ('employee_id.active', '=', True)]
        if search:
            domain += [('employee_name', 'ilike', search)]
        total  = self.search_count(domain)
        offset = (page - 1) * per_page
        recs   = self.search(domain, offset=offset, limit=per_page)
        pages  = max(1, math.ceil(total / per_page)) if total else 1
        return {'rows': [r._to_dict() for r in recs], 'total': total, 'page': page, 'pages': pages}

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
