from odoo import models, fields, api
import math


class KredilySalaryHold(models.Model):
    _name = 'kredily.salary.hold'
    _description = 'Kredily Salary On Hold'
    _order = 'id asc'

    entry_id      = fields.Char(string='ID', readonly=True)
    payroll_id    = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id   = fields.Many2one('hr.employee', ondelete='set null')
    employee_name = fields.Char(string='Employee Name', required=True)
    pay_action    = fields.Selection([
        ('pay',     'Pay'),
        ('on_hold', 'On Hold'),
    ], string='Pay Action', default='on_hold', required=True)
    start_period  = fields.Char(string='Start Period')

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
            'pay_action':    self.pay_action,
            'pay_action_label': 'Pay' if self.pay_action == 'pay' else 'On Hold',
            'start_period':  self.start_period or '',
        }

    # ── public API ─────────────────────────────────────────────
    @api.model
    def get_list(self, payroll_id, page=1, per_page=20, search=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1}
        domain = [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]
        if search:
            domain += [('employee_name', 'ilike', search)]
        total  = self.search_count(domain)
        offset = (page - 1) * per_page
        recs   = self.search(domain, offset=offset, limit=per_page)
        pages  = max(1, math.ceil(total / per_page)) if total else 1
        return {
            'rows':  [r._to_dict() for r in recs],
            'total': total,
            'page':  page,
            'pages': pages,
        }

    @api.model
    def create_entry(self, payroll_id, employee_id, employee_name, pay_action, start_period=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return False
        if employee_id:
            employee = self.env['hr.employee'].browse(employee_id)
            if not employee.exists() or not employee.active:
                return False
        rec = self.create({
            'payroll_id':    payroll_id,
            'employee_id':   employee_id or False,
            'employee_name': employee_name,
            'pay_action':    pay_action or 'on_hold',
            'start_period':  start_period or payroll.name or '',
        })
        return rec._to_dict()

    @api.model
    def delete_entry(self, record_id):
        rec = self.browse(record_id)
        if rec.exists():
            rec.unlink()
            return True
        return False

    @api.model
    def update_pay_action(self, record_id, pay_action):
        rec = self.browse(record_id)
        if rec.exists():
            rec.write({'pay_action': pay_action})
            return rec._to_dict()
        return False
