from odoo import models, fields, api


class TransportersOrderLine(models.Model):
    _name = 'transporters.order.line'
    _description = 'Transport Order Product Line'
    _order = 'sequence, id'

    order_id = fields.Many2one('transporters.order', string='Order', required=True, ondelete='cascade')
    sequence = fields.Integer(default=10)

    name = fields.Char(string='Description', required=True)
    quantity = fields.Float(string='Quantity', default=1.0)
    currency_id = fields.Many2one(related='order_id.currency_id', string='Currency')
    price_unit = fields.Monetary(string='Unit Price', currency_field='currency_id')
    amount = fields.Monetary(string='Amount', currency_field='currency_id', compute='_compute_amount', store=True)

    @api.depends('quantity', 'price_unit')
    def _compute_amount(self):
        for line in self:
            line.amount = line.quantity * line.price_unit
