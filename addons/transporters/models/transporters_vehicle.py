from odoo import models, fields


class TransportersVehicle(models.Model):
    _name = 'transporters.vehicle'
    _description = 'Transport Vehicle'
    _order = 'name'

    # Fields shown on the "Company Vehicles" page / "Add vehicle" form.
    reference = fields.Char(string='Reference')
    name = fields.Char(string='Registration No.', required=True)
    make = fields.Char(string='Make')
    model_name = fields.Char(string='Model')
    colour = fields.Char(string='Colour')
    chassis_number = fields.Char(string='Chassis Number')
    photo = fields.Binary(string='Photo', attachment=True)
    vehicle_type_ids = fields.Many2many(
        'transporters.vehicle.type',
        'transporters_vehicle_vehicle_type_rel',
        'vehicle_id', 'type_id',
        string='Vehicle types',
    )
    base_location = fields.Char(string='Base Location')

    # Legacy fields kept so existing rows are not lost.
    vehicle_type = fields.Char(string='Vehicle Type')
    capacity = fields.Float(string='Capacity')

    active = fields.Boolean(default=True)
    company_id = fields.Many2one('res.company', default=lambda self: self.env.company)
