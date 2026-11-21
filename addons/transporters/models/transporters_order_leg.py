from odoo import models, fields


class TransportersOrderLeg(models.Model):
    _name = 'transporters.order.leg'
    _description = 'Transport Order Leg'
    _order = 'sequence, id'

    order_id = fields.Many2one('transporters.order', string='Order', required=True, ondelete='cascade')
    sequence = fields.Integer(default=10)

    pickup_location = fields.Char(string='Pickup Location')
    drop_location = fields.Char(string='Drop Location')
    travel_date = fields.Date(string='Travel Date')
    travel_time = fields.Char(string='Travel Time')
    vehicle_id = fields.Many2one('transporters.vehicle', string='Vehicle')
    driver_id = fields.Many2one('transporters.driver', string='Driver')
