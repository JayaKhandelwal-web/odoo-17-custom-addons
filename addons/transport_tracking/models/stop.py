from odoo import models, fields

class TransportRouteStop(models.Model):
    _name = 'transport.route.stop'
    _description = 'Transport Route Stop'
    _order = 'sequence'

    name = fields.Char(string='Stop Name', required=True)
    sequence = fields.Integer(string='Sequence', default=10)
    route_id = fields.Many2one('transport.route', string='Route', ondelete='cascade')
    location_lat = fields.Float(string='Latitude', digits=(10, 7))
    location_lng = fields.Float(string='Longitude', digits=(10, 7))
    estimated_arrival_time = fields.Float(string='Est. Arrival Time (Hours from Start)')
