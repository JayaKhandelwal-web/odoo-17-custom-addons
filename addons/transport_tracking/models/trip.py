from odoo import models, fields, api, _

class TransportTrip(models.Model):
    _name = 'transport.trip'
    _description = 'Transport Trip'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'start_datetime desc'

    name = fields.Char(string='Trip Reference', required=True, copy=False, readonly=True, default=lambda self: _('New'))
    route_id = fields.Many2one('transport.route', string='Route', required=True, tracking=True)
    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Vehicle', required=True, tracking=True)
    driver_id = fields.Many2one('hr.employee', string='Driver', tracking=True)
    start_datetime = fields.Datetime(string='Start Date & Time', default=fields.Datetime.now, tracking=True)
    end_datetime = fields.Datetime(string='Actual End Date & Time', tracking=True)
    
    state = fields.Selection([
        ('draft', 'Draft'),
        ('started', 'In Progress'),
        ('delayed', 'Delayed'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled')
    ], string='Status', default='draft', tracking=True)

    current_stop_id = fields.Many2one('transport.route.stop', string='Current Location', 
                                      domain="[('route_id', '=', route_id)]", tracking=True)
    
    current_lat = fields.Float(string='Current Latitude', digits=(10, 7), tracking=True)
    current_lng = fields.Float(string='Current Longitude', digits=(10, 7), tracking=True)
    last_tracking_update = fields.Datetime(string='Last Update', tracking=True)
    
    progress = fields.Float(string='Trip Progress (%)', compute='_compute_progress', store=True)
    
    trip_stop_ids = fields.One2many('transport.trip.stop', 'trip_id', string='Trip Stops')

    @api.depends('current_stop_id', 'route_id.stop_ids')
    def _compute_progress(self):
        for record in self:
            if not record.route_id or not record.route_id.stop_ids:
                record.progress = 0.0
                continue
            
            total_stops = len(record.route_id.stop_ids)
            if record.state == 'completed':
                record.progress = 100.0
            elif record.current_stop_id:
                # Find sequence of current stop
                stops = record.route_id.stop_ids.sorted(lambda s: s.sequence)
                try:
                    current_index = list(stops.ids).index(record.current_stop_id.id) + 1
                    record.progress = (current_index / total_stops) * 100.0
                except ValueError:
                    record.progress = 0.0
            else:
                record.progress = 0.0

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', _('New')) == _('New'):
                vals['name'] = self.env['ir.sequence'].next_by_code('transport.trip') or _('New')
        return super().create(vals_list)

    def action_start(self):
        self.ensure_one()
        # Create trip-specific stops from route stops
        trip_stops = []
        for stop in self.route_id.stop_ids:
            trip_stops.append((0, 0, {
                'stop_id': stop.id,
                'state': 'pending',
            }))
        
        self.write({
            'state': 'started', 
            'start_datetime': fields.Datetime.now(),
            'last_tracking_update': fields.Datetime.now(),
            'trip_stop_ids': trip_stops
        })
        
        # Set initial coordinates if source stop has them
        if self.route_id.stop_ids:
            first_stop = self.route_id.stop_ids.sorted(lambda s: s.sequence)[0]
            self.write({
                'current_stop_id': first_stop.id,
                'current_lat': first_stop.location_lat,
                'current_lng': first_stop.location_lng
            })
            # Mark first stop as arrived
            start_stop = self.trip_stop_ids.filtered(lambda s: s.stop_id == first_stop)
            if start_stop:
                start_stop.write({'state': 'arrived', 'actual_arrival': fields.Datetime.now()})

    def action_complete(self):
        self.write({'state': 'completed', 'end_datetime': fields.Datetime.now()})

    def action_simulate_movement(self):
        self.ensure_one()
        if self.state != 'started':
            return
        
        stops = self.route_id.stop_ids.sorted(lambda s: s.sequence)
        if not stops:
            return

        if not self.current_stop_id:
            next_stop = stops[0]
        else:
            current_index = list(stops.ids).index(self.current_stop_id.id)
            if current_index + 1 < len(stops):
                next_stop = stops[current_index + 1]
            else:
                # Already at last stop
                return

        self.write({
            'current_stop_id': next_stop.id,
            'current_lat': next_stop.location_lat,
            'current_lng': next_stop.location_lng,
            'last_tracking_update': fields.Datetime.now()
        })
        
        # Mark the stop as arrived in the trip stop list
        trip_stop = self.trip_stop_ids.filtered(lambda s: s.stop_id == next_stop)
        if trip_stop:
            trip_stop.write({'state': 'arrived', 'actual_arrival': fields.Datetime.now()})
        
        # Post a message in the chatter
        self.message_post(body=_("Vehicle reached stop: %s") % next_stop.name)
