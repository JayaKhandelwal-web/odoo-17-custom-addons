from odoo import models, fields


class TransportersDriver(models.Model):
    _name = 'transporters.driver'
    _description = 'Transport Driver'
    _order = 'name'

    name = fields.Char(string='Driver Name', required=True)
    phone = fields.Char(string='Phone')
    license_number = fields.Char(string='License No.')
    email = fields.Char(string='Email')
    website = fields.Char(string='Website')
    facebook = fields.Char(string='Facebook')
    skype = fields.Char(string='Skype')
    category = fields.Char(string='Category')
    staff_id = fields.Many2one('res.users', string='Assigned Staff Member')
    vehicle_ids = fields.Many2many('transporters.vehicle.type', string='Vehicle Types')
    base_location = fields.Char(string='Base Location')
    internal_note = fields.Text(string='Internal Note')
    bank_details = fields.Text(string='Bank Details')
    photo = fields.Binary(string='Photo', attachment=True)
    active = fields.Boolean(default=True)
    company_id = fields.Many2one('res.company', default=lambda self: self.env.company)
