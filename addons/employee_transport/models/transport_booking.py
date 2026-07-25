import random
from odoo import api, fields, models
from odoo.exceptions import UserError


class TransportBooking(models.Model):
    _name = 'transport.booking'
    _description = 'Employee Trip Booking'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _rec_name = 'name'
    _order = 'booking_time desc'

    name = fields.Char('Booking Ref.', required=True, copy=False, readonly=True, default='New')

    trip_id = fields.Many2one('transport.trip', string='Trip', required=True,
                              ondelete='cascade', tracking=True,
                              domain=[('state', 'in', ('draft', 'confirmed', 'in_progress'))])
    employee_id = fields.Many2one('hr.employee', string='Employee', required=True, tracking=True)

    pickup_stop_id = fields.Many2one('transport.stop', string='Pick-up Stop',
                                     domain="[('route_id', '=', route_id), ('stop_type', 'in', ('pickup', 'both'))]")
    dropoff_stop_id = fields.Many2one('transport.stop', string='Drop-off Stop',
                                      domain="[('route_id', '=', route_id), ('stop_type', 'in', ('drop', 'both'))]")
    route_id = fields.Many2one(related='trip_id.route_id', string='Route', store=True)

    state = fields.Selection([
        ('booked', 'Booked'),
        ('boarded', 'Boarded'),
        ('dropped', 'Dropped'),
        ('cancelled', 'Cancelled'),
        ('no_show', 'No Show'),
    ], default='booked', required=True, tracking=True, string='Status')

    otp = fields.Char('OTP', size=6, copy=False, groups='employee_transport.group_transport_admin,employee_transport.group_transport_driver')
    booking_time = fields.Datetime('Booked On', default=fields.Datetime.now, readonly=True)
    boarding_time = fields.Datetime('Boarded At')
    dropoff_time = fields.Datetime('Dropped At')
    cancellation_reason = fields.Char('Cancellation Reason')

    is_night_shift = fields.Boolean(related='trip_id.is_night_shift', string='Night Shift', store=True)
    safe_drop_confirmed = fields.Boolean('Safe-Drop OTP Confirmed', default=False)

    trip_date = fields.Date(related='trip_id.date', string='Trip Date', store=True)
    driver_id = fields.Many2one(related='trip_id.driver_id', string='Driver', store=True)
    vehicle_id = fields.Many2one(related='trip_id.vehicle_id', string='Vehicle', store=True)

    rating_id = fields.Many2one('transport.rating', string='Rating', readonly=True)
    has_rating = fields.Boolean(compute='_compute_has_rating', store=True)

    @api.depends('rating_id')
    def _compute_has_rating(self):
        for rec in self:
            rec.has_rating = bool(rec.rating_id)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('transport.booking') or 'New'
            if not vals.get('otp'):
                vals['otp'] = str(random.randint(100000, 999999))
        return super().create(vals_list)

    def action_board(self):
        for rec in self:
            if rec.state != 'booked':
                raise UserError('Only booked passengers can board.')
            rec.state = 'boarded'
            rec.boarding_time = fields.Datetime.now()
            rec.message_post(body=f'{rec.employee_id.name} boarded at {rec.pickup_stop_id.name or "stop"}.')

    def action_verify_otp_and_board(self):
        self.ensure_one()
        return {
            'name': 'Verify OTP & Board',
            'type': 'ir.actions.act_window',
            'res_model': 'transport.booking',
            'view_mode': 'form',
            'res_id': self.id,
            'target': 'new',
        }

    def action_no_show(self):
        for rec in self:
            if rec.state != 'booked':
                raise UserError('Only booked passengers can be marked as no-show.')
            rec.state = 'no_show'

    def action_cancel(self):
        for rec in self:
            if rec.state in ('dropped',):
                raise UserError('Dropped bookings cannot be cancelled.')
            rec.state = 'cancelled'

    def action_add_rating(self):
        self.ensure_one()
        return {
            'name': 'Rate Your Trip',
            'type': 'ir.actions.act_window',
            'res_model': 'transport.rating',
            'view_mode': 'form',
            'target': 'new',
            'context': {
                'default_trip_id': self.trip_id.id,
                'default_booking_id': self.id,
                'default_employee_id': self.employee_id.id,
                'default_driver_id': self.driver_id.id,
            },
        }
