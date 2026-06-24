from odoo import models, fields, api

COMPONENT_NAMES = [
    ('incentive', 'Incentive'),
    ('salary_advance', 'Salary Advance'),
    ('salary_distribution_advance', 'salary distribution advance'),
    ('salary_advance_paid', 'salary advance paid'),
    ('extra_duties_15', 'EXTRA DUTIES TILL 15 TH'),
    ('salary_advance_1', 'Salary Advance 1'),
    ('salary_advance_2', 'Salary Advance 2'),
    ('salary_advance_3', 'Salary Advance 3'),
]


class KredilyAdhoc(models.Model):
    _name = 'kredily.adhoc'
    _description = 'Kredily Adhoc Salary Entry'
    _order = 'id asc'

    entry_id = fields.Char(string='Entry ID', readonly=True)
    payroll_id = fields.Many2one('kredily.payroll', string='Payroll Run', required=True, ondelete='cascade')
    employee_name = fields.Char(string='Employee Name', required=True)
    component_type = fields.Selection([
        ('earning', 'Earning'),
        ('deduction', 'Deduction'),
    ], string='Component Type', default='earning', required=True)
    component_name = fields.Selection(COMPONENT_NAMES, string='Component Name', required=True)
    amount = fields.Float(string='Amount', required=True)
    frequency = fields.Selection([
        ('one_time', 'One Time'),
        ('recurring', 'Recurring'),
    ], string='Frequency', default='one_time')
    till_month = fields.Char(string='Till Month')

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if not rec.entry_id:
                rec.entry_id = f"AT{rec.id:02d}"
        return records

    def _to_dict(self):
        return {
            'id': self.id,
            'entry_id': self.entry_id,
            'employee_name': self.employee_name,
            'component_type': dict(self._fields['component_type'].selection).get(self.component_type, ''),
            'component_type_key': self.component_type,
            'component_name': dict(COMPONENT_NAMES).get(self.component_name, self.component_name or ''),
            'component_name_key': self.component_name,
            'amount': self.amount,
            'frequency': self.frequency,
            'till_month': self.till_month or '',
        }

    @api.model
    def get_adhoc_list(self, payroll_id):
        records = self.search([('payroll_id', '=', payroll_id)])
        return [r._to_dict() for r in records]

    @api.model
    def create_adhoc(self, vals):
        record = self.create(vals)
        return record._to_dict()

    @api.model
    def update_adhoc(self, record_id, vals):
        record = self.browse(record_id)
        if record.exists():
            record.write(vals)
            return record._to_dict()
        return False

    @api.model
    def delete_adhoc(self, record_id):
        record = self.browse(record_id)
        if record.exists():
            record.unlink()
            return True
        return False

    @api.model
    def copy_from_previous_month(self, payroll_id):
        from datetime import date
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return False
        ps = payroll.period_start
        prev_month = ps.month - 1 if ps.month > 1 else 12
        prev_year = ps.year if ps.month > 1 else ps.year - 1
        prev_payroll = self.env['kredily.payroll'].search([
            ('period_start', '=', date(prev_year, prev_month, 1))
        ], limit=1)
        if not prev_payroll:
            return False
        prev_records = self.search([('payroll_id', '=', prev_payroll.id)])
        for rec in prev_records:
            self.create({
                'payroll_id': payroll_id,
                'employee_name': rec.employee_name,
                'component_type': rec.component_type,
                'component_name': rec.component_name,
                'amount': rec.amount,
                'frequency': rec.frequency,
                'till_month': rec.till_month,
            })
        return True
