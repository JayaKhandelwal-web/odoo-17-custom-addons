from odoo import models, fields


class TranzactUOM(models.Model):
    _name = 'tranzact.uom'
    _description = 'Unit of Measurement'
    _order = 'name asc'

    name = fields.Char(string='Unit Name', required=True)
    eway_bill_uom = fields.Char(string='E-Way Bill / E-Invoice UOM')
    description = fields.Char(string='Unit Description')
