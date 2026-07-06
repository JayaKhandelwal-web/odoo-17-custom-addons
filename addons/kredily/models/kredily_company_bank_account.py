from odoo import models, fields


class KredilyCompanyBankAccount(models.Model):
    _name = 'kredily.company.bank.account'
    _description = 'Kredily Company Bank Account'
    _order = 'id desc'

    company_id = fields.Many2one('res.company', required=True, ondelete='cascade')
    account_title = fields.Char(string='Account Title')
    bank_name = fields.Char(string='Bank Name')
    account_number = fields.Char(string='Account Number')
    branch_name = fields.Char(string='Branch Name')
    city = fields.Char(string='City')
    ifsc_code = fields.Char(string='IFSC Code')
    account_type = fields.Selection([
        ('current', 'Current Account'),
        ('savings', 'Savings Account'),
    ], string='Account Type', default='current')
    corporate_id = fields.Char(string='Corporate ID')
