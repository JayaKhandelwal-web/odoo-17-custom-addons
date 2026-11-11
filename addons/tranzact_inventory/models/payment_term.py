from odoo import fields, models


class TranzactPaymentTerm(models.Model):
    _name = 'tranzact.payment.term'
    _description = 'TranZact Payment Term'
    _order = 'id desc'

    name        = fields.Char(string='Term Name',    required=True)
    description = fields.Char(string='Description')
    days        = fields.Integer(string='Days',      default=0)
