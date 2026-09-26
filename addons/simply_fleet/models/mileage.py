from odoo import models, fields, api
from odoo.exceptions import ValidationError


class SimplyFleetMileage(models.Model):
    _name = 'simply.fleet.mileage'
    _description = 'Daily Mileage'
    _inherit = ['mail.thread']
    _order = 'date desc, id desc'
    _rec_name = 'vehicle_id'

    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        required=True,
        tracking=True,
        ondelete='cascade',
    )
    driver_id = fields.Many2one(
        'hr.employee',
        string='Entered By',
    )
    date = fields.Date(
        string='Date',
        required=True,
        default=fields.Date.context_today,
        tracking=True,
    )
    start_km = fields.Float(string='Starting Odometer', digits=(10, 1))
    end_km = fields.Float(string='Ending Odometer', digits=(10, 1))
    distance = fields.Float(
        string='Distance',
        compute='_compute_distance',
        store=True,
        digits=(10, 1),
    )
    is_distance_entry = fields.Boolean(
        string='Entered as Total Distance',
        default=False,
        help="Set when this record was entered via the \"Enter total "
             "distance driven\" toggle instead of separate Starting/Ending "
             "Odometer values — start_km/end_km still hold the underlying "
             "0/distance pair for the distance computation, but the UI "
             "needs this flag to know which fields to show again on edit.",
    )
    comments = fields.Char(string='Comments')

    @api.depends('start_km', 'end_km')
    def _compute_distance(self):
        for rec in self:
            rec.distance = max((rec.end_km or 0.0) - (rec.start_km or 0.0), 0.0)

    @api.onchange('vehicle_id')
    def _onchange_vehicle_id(self):
        if self.vehicle_id:
            self.driver_id = self.vehicle_id.driver_id
            self.start_km = self._get_last_known_odometer(self.vehicle_id)

    def _get_last_known_odometer(self, vehicle):
        last_entry = self.search(
            [('vehicle_id', '=', vehicle.id)],
            order='date desc, id desc', limit=1,
        )
        if last_entry:
            return last_entry.end_km
        last_fuel_log = self.env['simply.fleet.fuel.log'].search(
            [('vehicle_id', '=', vehicle.id)],
            order='datetime desc', limit=1,
        )
        if last_fuel_log:
            return last_fuel_log.odometer
        return vehicle.initial_odometer

    @api.constrains('start_km', 'end_km')
    def _check_odometer_values(self):
        for rec in self:
            if rec.end_km and rec.start_km and rec.end_km < rec.start_km:
                raise ValidationError('Ending Odo must be greater than or equal to Starting Odo')
