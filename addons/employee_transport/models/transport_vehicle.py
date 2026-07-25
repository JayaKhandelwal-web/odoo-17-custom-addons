from datetime import date, timedelta
from odoo import api, fields, models


class TransportVehicle(models.Model):
    _name = 'transport.vehicle'
    _description = 'Transport Vehicle'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _rec_name = 'name'
    _order = 'name'

    name = fields.Char('Vehicle Name / Number', required=True, tracking=True)
    registration_no = fields.Char('Registration No.', required=True, copy=False, tracking=True)
    vehicle_type = fields.Selection([
        ('sedan', 'Sedan'), ('suv', 'SUV'), ('van', 'Van'),
        ('minibus', 'Minibus'), ('bus', 'Bus'),
    ], string='Type', required=True, default='van', tracking=True)
    capacity = fields.Integer('Seating Capacity', required=True, default=6, tracking=True)
    fuel_type = fields.Selection([
        ('petrol', 'Petrol'), ('diesel', 'Diesel'), ('cng', 'CNG'), ('electric', 'Electric'),
    ], string='Fuel Type', default='diesel')
    color = fields.Char('Color')

    driver_id = fields.Many2one(
        'hr.employee', string='Default Driver',
        domain=[('is_transport_driver', '=', True)], tracking=True)
    vendor_id = fields.Many2one('res.partner', string='Vendor / Operator', tracking=True)

    status = fields.Selection([
        ('available', 'Available'), ('in_use', 'In Use'),
        ('maintenance', 'Under Maintenance'), ('inactive', 'Inactive'),
    ], default='available', required=True, tracking=True)

    insurance_no = fields.Char('Insurance Policy No.')
    insurance_expiry = fields.Date('Insurance Expiry', tracking=True)
    puc_no = fields.Char('PUC Certificate No.')
    puc_expiry = fields.Date('PUC Expiry', tracking=True)
    permit_expiry = fields.Date('Permit Expiry', tracking=True)
    speed_limit_kmh = fields.Integer('Speed Limit (km/h)', default=60)

    notes = fields.Text('Notes')

    trip_ids = fields.One2many('transport.trip', 'vehicle_id', string='Trip History')
    trip_count = fields.Integer(compute='_compute_trip_count', string='Trip Count', store=True)

    doc_alert = fields.Selection([
        ('ok', 'Valid'), ('expiring', 'Expiring Soon'), ('expired', 'Expired'),
    ], string='Document Status', compute='_compute_doc_alert', store=True)

    @api.depends('trip_ids')
    def _compute_trip_count(self):
        for rec in self:
            rec.trip_count = len(rec.trip_ids)

    @api.depends('insurance_expiry', 'puc_expiry', 'permit_expiry')
    def _compute_doc_alert(self):
        today = date.today()
        warn_threshold = today + timedelta(days=30)
        for rec in self:
            dates = [d for d in [rec.insurance_expiry, rec.puc_expiry, rec.permit_expiry] if d]
            if not dates:
                rec.doc_alert = 'ok'
                continue
            min_date = min(dates)
            if min_date < today:
                rec.doc_alert = 'expired'
            elif min_date <= warn_threshold:
                rec.doc_alert = 'expiring'
            else:
                rec.doc_alert = 'ok'

    def action_view_trips(self):
        self.ensure_one()
        return {
            'name': 'Vehicle Trips',
            'type': 'ir.actions.act_window',
            'res_model': 'transport.trip',
            'view_mode': 'list,form',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }

    def action_set_maintenance(self):
        self.status = 'maintenance'

    def action_set_available(self):
        self.status = 'available'
