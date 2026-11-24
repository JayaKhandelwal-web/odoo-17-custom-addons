from odoo import models, fields


class TransportersDriverAddress(models.Model):
    _name = 'transporters.driver.address'
    _description = 'Driver Address'
    _order = 'id desc'

    driver_id = fields.Many2one('transporters.driver', string='Driver', required=True, ondelete='cascade')
    street = fields.Char(string='Address 1')
    street2 = fields.Char(string='Address 2')
    street3 = fields.Char(string='Address 3')
    city = fields.Char(string='City')
    state_name = fields.Char(string='State')
    zip = fields.Char(string='Postcode')
    country_id = fields.Many2one('res.country', string='Country')
