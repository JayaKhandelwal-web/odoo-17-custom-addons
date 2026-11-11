from odoo import fields, models


class TranzactTaxOption(models.Model):
    _name = 'tranzact.tax.option'
    _description = 'TranZact Tax Option'
    _order = 'sequence, id'

    name       = fields.Char(string='Tax Name', required=True)
    sequence   = fields.Integer(string='Sequence', default=10)
    is_enabled = fields.Boolean(string='Enabled', default=True)
