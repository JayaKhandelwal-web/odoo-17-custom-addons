from odoo import fields, models


class TranzactSplitOption(models.Model):
    _name = 'tranzact.split.option'
    _description = 'TranZact Split Option'
    _order = 'id desc'

    name = fields.Char(string='Name', required=True)
