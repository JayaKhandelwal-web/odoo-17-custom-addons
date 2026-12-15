from odoo import models, fields


class TransportersVehicleType(models.Model):
    _name = 'transporters.vehicle.type'
    _description = 'Vehicle Type'
    _order = 'sequence, id'

    name = fields.Char(string='Vehicle Type', required=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)

    # Vehicle Types settings form (matches the live site)
    description = fields.Char(string='Description')
    cargo_limit = fields.Integer(string='Cargo limits')
    group_id = fields.Many2one('transporters.vehicle.group', string='Group', ondelete='set null')
    cargo_manifest_id = fields.Many2one('transporters.cargo.manifest', string='Cargo Manifest', ondelete='set null')
    vehicle_stay_id = fields.Many2one('transporters.vehicle.stay', string='Vehicle Stay', ondelete='set null')
    measurement = fields.Selection([
        ('google', 'Google Driving'), ('straight', 'Straight Line'),
    ], string='Measurements', default='google')
    speed = fields.Float(string='Speed (km/h)')
    instant_price = fields.Boolean(string='Instant Price', default=False)
