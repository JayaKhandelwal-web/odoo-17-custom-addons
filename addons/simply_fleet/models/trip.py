from odoo import models, fields, api


class SimplyFleetTrip(models.Model):
    _name = 'simply.fleet.trip'
    _description = 'Vehicle Trip'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'departure_datetime desc'

    name = fields.Char(
        string='Trip',
        readonly=True,
        copy=False,
        default='New',
    )
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        required=True,
        tracking=True,
    )
    status = fields.Selection([
        ('draft', 'Scheduled'),
        ('in_progress', 'Ongoing'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled'),
    ], string='Status', default='draft', required=True, tracking=True)

    departure_datetime = fields.Datetime(string='Departure Date and Time', required=True, tracking=True)
    departure_location = fields.Char(string='Departure Location')
    arrival_datetime = fields.Datetime(string='Arrival Date and Time', tracking=True)
    arrival_location = fields.Char(string='Arrival Location')

    start_odo = fields.Float(string='Starting Odo', digits=(10, 1))
    end_odo = fields.Float(string='Ending Odo', digits=(10, 1))
    trip_distance = fields.Float(
        string='Trip Distance',
        compute='_compute_trip_distance',
        store=True,
        digits=(10, 1),
    )
    trip_duration = fields.Float(
        string='Trip Duration',
        compute='_compute_trip_duration',
        store=True,
        help='Duration in hours between departure and arrival',
    )

    driver_id = fields.Many2one(
        'hr.employee',
        string='Trip By',
        domain=[('job_title', 'ilike', 'driver')],
        help='Driver assigned to this trip',
    )
    notes = fields.Text(string='Comments')
    attachment_ids = fields.Many2many('ir.attachment', string='Attachments')

    NOTIFICATION_OPTIONS = [
        ('not_set', 'Not Set'),
        ('at_time', 'At time of trip'),
        ('15_min', '15 minutes before'),
        ('30_min', '30 minutes before'),
        ('1_hour', '1 hour before'),
        ('3_hour', '3 hours before'),
        ('6_hour', '6 hours before'),
        ('12_hour', '12 hours before'),
        ('1_day', '1 day before'),
    ]
    first_notification = fields.Selection(NOTIFICATION_OPTIONS, string='First Notification', default='not_set')
    second_notification = fields.Selection(NOTIFICATION_OPTIONS, string='Second Notification', default='not_set')
    trip_instructions = fields.Text(string='Trip Instructions')

    @api.depends('start_odo', 'end_odo')
    def _compute_trip_distance(self):
        for rec in self:
            diff = (rec.end_odo or 0.0) - (rec.start_odo or 0.0)
            rec.trip_distance = max(diff, 0.0)

    @api.depends('departure_datetime', 'arrival_datetime')
    def _compute_trip_duration(self):
        for rec in self:
            if rec.departure_datetime and rec.arrival_datetime and rec.arrival_datetime > rec.departure_datetime:
                delta = rec.arrival_datetime - rec.departure_datetime
                rec.trip_duration = delta.total_seconds() / 3600.0
            else:
                rec.trip_duration = 0.0

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('simply.fleet.trip') or 'New'
        return super().create(vals_list)
