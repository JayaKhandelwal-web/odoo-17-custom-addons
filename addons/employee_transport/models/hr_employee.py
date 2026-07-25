from odoo import api, fields, models


class HrEmployee(models.Model):
    _inherit = 'hr.employee'

    is_transport_driver = fields.Boolean('Is Transport Driver', default=False, tracking=True)
    license_no = fields.Char('Driving License No.', groups='employee_transport.group_transport_admin')
    license_expiry = fields.Date('License Expiry', groups='employee_transport.group_transport_admin')
    license_type = fields.Selection([
        ('lmv', 'LMV'), ('hmv', 'HMV'), ('mcwog', 'MCWOG'), ('other', 'Other')
    ], string='License Type')

    driver_trip_ids = fields.One2many('transport.trip', 'driver_id', string='Trips Driven')
    driver_trip_count = fields.Integer('Trips Count', compute='_compute_driver_trip_count')
    driver_avg_rating = fields.Float('Avg. Rating', compute='_compute_driver_avg_rating', digits=(4, 2))

    employee_booking_ids = fields.One2many('transport.booking', 'employee_id', string='Bookings')

    @api.depends('driver_trip_ids')
    def _compute_driver_trip_count(self):
        for rec in self:
            rec.driver_trip_count = len(rec.driver_trip_ids)

    def _compute_driver_avg_rating(self):
        Rating = self.env['transport.rating']
        for rec in self:
            ratings = Rating.search([('driver_id', '=', rec.id), ('driver_rating', '!=', False)])
            if ratings:
                total = sum(int(r.driver_rating) for r in ratings)
                rec.driver_avg_rating = total / len(ratings)
            else:
                rec.driver_avg_rating = 0.0
