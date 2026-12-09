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

    vehicle_type = fields.Char(string='Vehicle Type')
    return_journey = fields.Boolean(string='Return Journey Needed')
    return_date = fields.Date(string='Return Start Date')
    return_time = fields.Char(string='Return Start Time')
    fixed_end = fields.Boolean(string='Fixed End Time')
    end_date = fields.Date(string='End Date')
    end_time = fields.Char(string='End Time')
    via_stops = fields.Text(string='Via Stops', help='One via stop per line, in journey order.')
    distance_km = fields.Float(string='Distance (km)', digits=(12, 2))
    duration_min = fields.Integer(string='Duration (min)')
