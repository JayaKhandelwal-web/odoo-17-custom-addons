from odoo import api, fields, models


class TransportTripStop(models.Model):
    _name = 'transport.trip.stop'
    _description = 'Trip Stop Status'
    _order = 'sequence, id'

    trip_id = fields.Many2one('transport.trip', required=True, ondelete='cascade')
    stop_id = fields.Many2one('transport.stop', string='Stop', required=True, ondelete='restrict')
    sequence = fields.Integer('Order', default=10)
    name = fields.Char(related='stop_id.name', string='Stop Name', store=True)
    stop_type = fields.Selection(related='stop_id.stop_type', string='Type', store=True)
    address = fields.Char(related='stop_id.address', string='Address', store=True)

    status = fields.Selection([
        ('pending', 'Pending'),
        ('approaching', 'Approaching (1 km)'),
        ('reached', 'Reached'),
        ('completed', 'Completed'),
        ('skipped', 'Skipped'),
    ], default='pending', required=True, tracking=True)

    arrival_time = fields.Datetime('Arrived At')
    departure_time = fields.Datetime('Departed At')
    headcount_boarded = fields.Integer('Boarded')
    headcount_alighted = fields.Integer('Alighted')
    delay_minutes = fields.Integer('Delay (min)', default=0)
    driver_notes = fields.Char('Driver Notes')

    @api.onchange('status')
    def _onchange_status(self):
        if self.status == 'reached' and not self.arrival_time:
            self.arrival_time = fields.Datetime.now()
        if self.status == 'completed' and not self.departure_time:
            self.departure_time = fields.Datetime.now()
