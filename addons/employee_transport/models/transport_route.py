from odoo import api, fields, models


class TransportRoute(models.Model):
    _name = 'transport.route'
    _description = 'Transport Route'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _rec_name = 'name'
    _order = 'name'

    name = fields.Char('Route Name', required=True, tracking=True)
    code = fields.Char('Route Code', copy=False)

    origin_name = fields.Char('Org A — Pick-up HQ', required=True)
    origin_address = fields.Text('Origin Address')
    origin_latitude = fields.Float('Origin Latitude', digits=(10, 7))
    origin_longitude = fields.Float('Origin Longitude', digits=(10, 7))

    destination_name = fields.Char('Org B — Drop-off HQ', required=True)
    destination_address = fields.Text('Destination Address')
    destination_latitude = fields.Float('Destination Latitude', digits=(10, 7))
    destination_longitude = fields.Float('Destination Longitude', digits=(10, 7))

    stop_ids = fields.One2many('transport.stop', 'route_id', string='Intermediate Stops')
    stop_count = fields.Integer('Stops', compute='_compute_stop_count')

    shift_type = fields.Selection([
        ('morning', 'Morning Shift'),
        ('evening', 'Evening Shift'),
        ('night', 'Night Shift'),
        ('custom', 'Custom'),
    ], string='Shift', default='morning', tracking=True)
    shift_time = fields.Float('Shift Start Time (HH.MM)', help='e.g. 9.0 for 9:00 AM')

    total_distance_km = fields.Float('Total Distance (km)')
    estimated_duration_min = fields.Integer('Estimated Duration (min)')
    is_night_route = fields.Boolean('Night Route', tracking=True)
    active = fields.Boolean(default=True)

    trip_ids = fields.One2many('transport.trip', 'route_id', string='Trip History')
    trip_count = fields.Integer('Trip Count', compute='_compute_trip_count')

    notes = fields.Text('Notes')

    @api.depends('stop_ids')
    def _compute_stop_count(self):
        for rec in self:
            rec.stop_count = len(rec.stop_ids)

    @api.depends('trip_ids')
    def _compute_trip_count(self):
        for rec in self:
            rec.trip_count = len(rec.trip_ids)

    def action_view_trips(self):
        self.ensure_one()
        return {
            'name': 'Route Trips',
            'type': 'ir.actions.act_window',
            'res_model': 'transport.trip',
            'view_mode': 'list,form',
            'domain': [('route_id', '=', self.id)],
            'context': {'default_route_id': self.id},
        }
