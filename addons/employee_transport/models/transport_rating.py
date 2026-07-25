from odoo import api, fields, models
from odoo.exceptions import UserError


class TransportRating(models.Model):
    _name = 'transport.rating'
    _description = 'Trip Rating'
    _rec_name = 'name'
    _order = 'rating_date desc'

    name = fields.Char('Rating Ref.', compute='_compute_name', store=True)

    trip_id = fields.Many2one('transport.trip', string='Trip', required=True, ondelete='cascade')
    booking_id = fields.Many2one('transport.booking', string='Booking', ondelete='set null')
    employee_id = fields.Many2one('hr.employee', string='Employee', required=True)
    driver_id = fields.Many2one('hr.employee', string='Driver')

    driver_rating = fields.Selection([
        ('1', '1 - Very Poor'), ('2', '2 - Poor'), ('3', '3 - Average'),
        ('4', '4 - Good'), ('5', '5 - Excellent'),
    ], string='Driver Rating', required=True)
    comfort_rating = fields.Selection([
        ('1', '1 - Very Poor'), ('2', '2 - Poor'), ('3', '3 - Average'),
        ('4', '4 - Good'), ('5', '5 - Excellent'),
    ], string='Comfort Rating')
    punctuality_rating = fields.Selection([
        ('1', '1 - Very Poor'), ('2', '2 - Poor'), ('3', '3 - Average'),
        ('4', '4 - Good'), ('5', '5 - Excellent'),
    ], string='Punctuality Rating')
    overall_rating = fields.Float('Overall (avg)', compute='_compute_overall_rating', store=True, digits=(4, 2))
    comments = fields.Text('Comments / Feedback')
    rating_date = fields.Datetime('Rated On', default=fields.Datetime.now, readonly=True)

    trip_date = fields.Date(related='trip_id.date', string='Trip Date', store=True)
    route_id = fields.Many2one(related='trip_id.route_id', string='Route', store=True)

    @api.depends('trip_id', 'employee_id')
    def _compute_name(self):
        for rec in self:
            trip = rec.trip_id.name or ''
            emp = rec.employee_id.name or ''
            rec.name = f'Rating — {trip} / {emp}'

    @api.depends('driver_rating', 'comfort_rating', 'punctuality_rating')
    def _compute_overall_rating(self):
        for rec in self:
            scores = [int(r) for r in [rec.driver_rating, rec.comfort_rating, rec.punctuality_rating] if r]
            rec.overall_rating = sum(scores) / len(scores) if scores else 0.0

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if rec.booking_id and not rec.booking_id.rating_id:
                rec.booking_id.rating_id = rec.id
        return records
