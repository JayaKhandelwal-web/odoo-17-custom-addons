from odoo import models, fields


class TransportersDriverContact(models.Model):
    _name = 'transporters.driver.contact'
    _description = 'Driver Contact'
    _order = 'id desc'

    driver_id = fields.Many2one('transporters.driver', string='Driver', required=True, ondelete='cascade')
    name = fields.Char(string='First name', required=True)
    surname = fields.Char(string='Surname')
    email = fields.Char(string='E-mail address')
    phone = fields.Char(string='Phone')
    mobile = fields.Char(string='Mobile')
    position = fields.Char(string='Position')
