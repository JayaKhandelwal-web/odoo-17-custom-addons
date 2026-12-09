from odoo import models, fields


class TransportersProductCategory(models.Model):
    """Products > Categories: groups products are sold under."""
    _name = 'transporters.product.category'
    _description = 'Product Category'
    _order = 'id'

    name = fields.Char(string='Product Category', required=True)
    active = fields.Boolean(default=True)


class TransportersProduct(models.Model):
    """Products > Products: items that can be added to an order."""
    _name = 'transporters.product'
    _description = 'Product'
    _order = 'id'

    name = fields.Char(string='Product', required=True)
    category_id = fields.Many2one('transporters.product.category', string='Category', ondelete='set null')
    price = fields.Float(string='Price', digits=(12, 2))
    account_code = fields.Char(string='Accounting Account Code')
    item_code = fields.Char(string='Accounting Item Code')
    max_quantity = fields.Integer(string='Max Quantity')
    active = fields.Boolean(default=True)
