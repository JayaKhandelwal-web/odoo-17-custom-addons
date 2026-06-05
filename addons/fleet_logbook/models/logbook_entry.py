from odoo import models, fields, api


class FleetLogbookEntry(models.Model):
    _name = 'fleet.logbook.entry'
    _description = 'Fleet Logbook Entry'
    _order = 'date desc, vehicle_id'
    _rec_name = 'display_name'

    # ── Core fields ───────────────────────────────────────────
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        required=True,
        ondelete='cascade',
    )
    vehicle_type = fields.Selection(
        [('bus', 'Bus'), ('cab', 'Cab')],
        string='Type',
        required=True,
        default='bus',
    )
    date = fields.Date(
        string='Date',
        required=True,
        default=fields.Date.today,
    )
    day = fields.Char(
        string='Day',
        compute='_compute_day',
        store=True,
    )
    company_id = fields.Many2one(
        'res.company',
        string='Company',
        default=lambda self: self.env.company,
    )
    remarks = fields.Char(string='Remarks')

    # ── Bus-specific fields ───────────────────────────────────
    trip_number = fields.Integer(string='Trips')
    running_km = fields.Float(string='Running KM', digits=(10, 2))
    extra_km = fields.Float(string='Extra KM', digits=(10, 2))

    # ── Cab-specific fields ───────────────────────────────────
    start_odometer = fields.Float(string='Start Odometer', digits=(10, 2))
    end_odometer = fields.Float(string='End Odometer', digits=(10, 2))

    # ── Common computed ───────────────────────────────────────
    distance = fields.Float(
        string='Distance (km)',
        compute='_compute_distance',
        store=True,
        digits=(10, 2),
    )
    display_name = fields.Char(
        string='Name',
        compute='_compute_display_name',
        store=True,
    )

    # ── Computes ──────────────────────────────────────────────
    @api.depends('date')
    def _compute_day(self):
        for rec in self:
            rec.day = rec.date.strftime('%A') if rec.date else ''

    @api.depends('vehicle_type', 'running_km', 'extra_km',
                 'trip_number', 'start_odometer', 'end_odometer')
    def _compute_distance(self):
        for rec in self:
            if rec.vehicle_type == 'cab':
                rec.distance = max(0.0, rec.end_odometer - rec.start_odometer)
            else:
                # Total = Running KM × Total Trips + Extra KM
                rec.distance = (rec.running_km * rec.trip_number) + rec.extra_km

    @api.depends('vehicle_id', 'date')
    def _compute_display_name(self):
        for rec in self:
            v = rec.vehicle_id.name or ''
            d = rec.date.strftime('%d %b %Y') if rec.date else ''
            rec.display_name = f"{v} / {d}" if v and d else v or d
