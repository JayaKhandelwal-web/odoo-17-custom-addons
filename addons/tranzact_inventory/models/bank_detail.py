from odoo import fields, models


class TranzactBankDetail(models.Model):
    _name = 'tranzact.bank.detail'
    _description = 'TranZact Bank Detail'
    _order = 'id desc'

    ac_name    = fields.Char(string='Account Name', required=True)
    ac_number  = fields.Char(string='Account No',   required=True)
    bank_name  = fields.Char(string='Bank Name',    required=True)
    branch     = fields.Char(string='Branch',       required=True)
    swift_code = fields.Char(string='Swift Code')
    ifsc       = fields.Char(string='IFSC',         required=True)
    micr       = fields.Char(string='MICR')
    address    = fields.Char(string='Address')
    is_default = fields.Boolean(string='Mark as Default', default=False)
