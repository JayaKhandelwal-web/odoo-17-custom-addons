from odoo import fields, models


class TransportStop(models.Model):
    _name = 'transport.stop'
    _description = 'Route Stop'
    _order = 'route_id, sequence, id'

    name = fields.Char('Stop Name', required=True)
    route_id = fields.Many2one('transport.route', string='Route', required=True, ondelete='cascade')
    sequence = fields.Integer('Order', default=10)
    address = fields.Char('Address')
    landmark = fields.Char('Landmark / Description')
    latitude = fields.Float('Latitude', digits=(10, 7))
    longitude = fields.Float('Longitude', digits=(10, 7))
    geofence_radius_m = fields.Integer('Geofence Radius (m)', default=100)
    stop_type = fields.Selection([
        ('pickup', 'Pick-up Only'),
        ('drop', 'Drop-off Only'),
        ('both', 'Pick-up & Drop-off'),
    ], string='Stop Type', default='both', required=True)
    expected_wait_min = fields.Integer('Expected Wait (min)', default=2)
    active = fields.Boolean(default=True)

    employee_ids = fields.Many2many(
        'hr.employee', string='Assigned Employees',
        help='Employees whose home stop is this location')
