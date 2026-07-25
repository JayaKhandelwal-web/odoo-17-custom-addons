import random
from odoo import api, fields, models
from odoo.exceptions import UserError


class TransportTrip(models.Model):
    _name = 'transport.trip'
    _description = 'Transport Trip'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _rec_name = 'name'
    _order = 'date desc, name desc'

    name = fields.Char('Trip Reference', required=True, copy=False, readonly=True, default='New')

    route_id = fields.Many2one('transport.route', string='Route', required=True,
                               tracking=True, ondelete='restrict')
    vehicle_id = fields.Many2one('transport.vehicle', string='Vehicle', required=True,
                                 tracking=True, ondelete='restrict',
                                 domain=[('status', 'in', ['available', 'in_use'])])
    driver_id = fields.Many2one('hr.employee', string='Driver', required=True,
                                tracking=True, domain=[('is_transport_driver', '=', True)])

    date = fields.Date('Trip Date', required=True, default=fields.Date.today, tracking=True)
    shift_type = fields.Selection(related='route_id.shift_type', store=True, string='Shift')
    scheduled_departure = fields.Datetime('Scheduled Departure', tracking=True)
    actual_departure = fields.Datetime('Actual Departure', tracking=True)
    actual_arrival = fields.Datetime('Actual Arrival', tracking=True)

    state = fields.Selection([
        ('draft', 'Draft'),
        ('confirmed', 'Confirmed'),
        ('in_progress', 'In Progress'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled'),
    ], default='draft', required=True, tracking=True, string='Status')

    is_night_shift = fields.Boolean('Night Shift', tracking=True)
    is_female_only = fields.Boolean('Female-only Cab', tracking=True)
    sos_triggered = fields.Boolean('SOS Triggered', default=False, tracking=True)
    sos_time = fields.Datetime('SOS Time')
    sos_notes = fields.Text('SOS Details')

    speed_limit_kmh = fields.Integer(related='vehicle_id.speed_limit_kmh', string='Speed Limit (km/h)', store=True)
    speed_violations = fields.Integer('Speed Violations', default=0)
    total_distance_km = fields.Float('Distance Covered (km)')

    last_latitude = fields.Float('Last Latitude', digits=(10, 7))
    last_longitude = fields.Float('Last Longitude', digits=(10, 7))
    last_gps_update = fields.Datetime('Last GPS Update')

    trip_stop_ids = fields.One2many('transport.trip.stop', 'trip_id', string='Stop Status')
    booking_ids = fields.One2many('transport.booking', 'trip_id', string='Bookings')

    confirmed_seats = fields.Integer('Confirmed Bookings', compute='_compute_seat_counts')
    boarded_count = fields.Integer('On Board', compute='_compute_seat_counts')
    available_seats = fields.Integer('Available Seats', compute='_compute_seat_counts')

    origin_name = fields.Char(related='route_id.origin_name', string='From', store=True)
    destination_name = fields.Char(related='route_id.destination_name', string='To', store=True)
    vehicle_capacity = fields.Integer(related='vehicle_id.capacity', string='Capacity', store=True)

    notes = fields.Text('Notes')

    @api.depends('booking_ids.state', 'vehicle_id.capacity')
    def _compute_seat_counts(self):
        for rec in self:
            bookings = rec.booking_ids
            rec.confirmed_seats = len(bookings.filtered(lambda b: b.state in ('booked', 'boarded')))
            rec.boarded_count = len(bookings.filtered(lambda b: b.state == 'boarded'))
            capacity = rec.vehicle_id.capacity or 0
            rec.available_seats = max(0, capacity - rec.confirmed_seats)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('transport.trip') or 'New'
        return super().create(vals_list)

    @api.onchange('route_id')
    def _onchange_route_id(self):
        if self.route_id:
            self.is_night_shift = self.route_id.is_night_route
            self.is_female_only = False

    def action_confirm(self):
        for rec in self:
            if rec.state != 'draft':
                raise UserError('Only draft trips can be confirmed.')
            if not rec.vehicle_id or not rec.driver_id:
                raise UserError('Vehicle and Driver are required to confirm a trip.')
            rec._populate_trip_stops()
            rec.state = 'confirmed'
            rec.vehicle_id.status = 'in_use'
            rec.message_post(body='Trip confirmed.')

    def action_start(self):
        for rec in self:
            if rec.state != 'confirmed':
                raise UserError('Only confirmed trips can be started.')
            rec.state = 'in_progress'
            rec.actual_departure = fields.Datetime.now()
            rec.message_post(body='Trip started — vehicle departed.')

    def action_complete(self):
        for rec in self:
            if rec.state != 'in_progress':
                raise UserError('Only in-progress trips can be completed.')
            rec.state = 'completed'
            rec.actual_arrival = fields.Datetime.now()
            rec.vehicle_id.status = 'available'
            rec.booking_ids.filtered(lambda b: b.state == 'boarded').write({'state': 'dropped'})
            rec.message_post(body='Trip completed successfully.')

    def action_cancel(self):
        for rec in self:
            if rec.state in ('completed',):
                raise UserError('Completed trips cannot be cancelled.')
            if rec.state == 'in_progress':
                rec.vehicle_id.status = 'available'
            rec.state = 'cancelled'
            rec.booking_ids.filtered(lambda b: b.state in ('booked', 'boarded')).write({'state': 'cancelled'})
            rec.message_post(body='Trip cancelled.')

    def action_reset_draft(self):
        for rec in self:
            if rec.state not in ('confirmed', 'cancelled'):
                raise UserError('Only confirmed or cancelled trips can be reset to draft.')
            rec.state = 'draft'
            rec.trip_stop_ids.unlink()

    def action_sos(self):
        self.ensure_one()
        if not self.sos_triggered:
            self.sos_triggered = True
            self.sos_time = fields.Datetime.now()
            self.message_post(
                body='<strong style="color:red;">🚨 SOS ALERT TRIGGERED</strong><br/>'
                     f'Time: {fields.Datetime.now()}<br/>'
                     f'Last GPS: {self.last_latitude}, {self.last_longitude}',
                message_type='notification',
            )

    def _populate_trip_stops(self):
        self.ensure_one()
        self.trip_stop_ids.unlink()
        stops_data = []
        for stop in self.route_id.stop_ids.sorted('sequence'):
            stops_data.append({
                'trip_id': self.id,
                'stop_id': stop.id,
                'sequence': stop.sequence,
                'status': 'pending',
            })
        if stops_data:
            self.env['transport.trip.stop'].create(stops_data)

    def action_view_bookings(self):
        self.ensure_one()
        return {
            'name': 'Bookings',
            'type': 'ir.actions.act_window',
            'res_model': 'transport.booking',
            'view_mode': 'list,form',
            'domain': [('trip_id', '=', self.id)],
            'context': {'default_trip_id': self.id},
        }
