from odoo import api, fields, models


class KredilyExpenseClaim(models.Model):
    _name = 'kredily.expense.claim'
    _description = 'Kredily Expense Claim'
    _order = 'claim_date desc, id desc'

    employee_id = fields.Many2one('hr.employee', string='Employee', required=True, ondelete='cascade')
    claim_number = fields.Char(string='Claim Number')
    category = fields.Selection([
        ('travel', 'Travel'),
        ('food', 'Food'),
        ('accommodation', 'Accommodation'),
        ('office_supplies', 'Office Supplies'),
        ('other', 'Other'),
    ], string='Category', required=True, default='other')
    merchant = fields.Char(string='Merchant')
    amount = fields.Float(string='Amount', required=True)
    claim_date = fields.Date(string='Claim Date', default=fields.Date.context_today)
    receipt = fields.Binary(string='Receipt', attachment=True)
    receipt_filename = fields.Char(string='Receipt Filename')
    notes = fields.Char(string='Notes')
    status = fields.Selection([
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('reimbursed', 'Reimbursed'),
    ], string='Status', default='pending', required=True)
    reimbursed_date = fields.Date(string='Reimbursed Date')

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get('claim_number'):
                seq = self.search_count([]) + 1
                vals['claim_number'] = 'EXP-%04d' % seq
        return super().create(vals_list)

    def _to_dict(self):
        status_label = dict(self._fields['status'].selection).get(self.status, self.status)
        category_label = dict(self._fields['category'].selection).get(self.category, self.category)
        return {
            'id': self.id,
            'claim_number': self.claim_number or '',
            'category': category_label,
            'merchant': self.merchant or '',
            'amount': self.amount,
            'claim_date': self.claim_date.strftime('%d %b %Y') if self.claim_date else '',
            'has_receipt': bool(self.receipt),
            'status': status_label,
            'raw_status': self.status,
            'notes': self.notes or '',
        }
