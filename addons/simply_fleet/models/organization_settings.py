from odoo import models, fields, api


class SimplyFleetOrganizationSettings(models.Model):
    _name = 'simply.fleet.organization.settings'
    _description = 'Organization Settings'

    distance_uom = fields.Selection([
        ('hours', 'Hours'),
        ('km', 'Kilometers'),
        ('miles', 'Miles'),
    ], string='Distance', default='km')
    volume_uom = fields.Selection([
        ('gallons_uk', 'Gallons (UK)'),
        ('gallons_us', 'Gallons (US)'),
        ('liters', 'Liters'),
    ], string='Volume', default='liters')
    consumption_uom = fields.Selection([
        ('km_g_uk', 'km/g (UK)'),
        ('km_g_us', 'km/g (US)'),
        ('km_l', 'km/L'),
        ('l_100km', 'L/100km'),
        ('mi_l', 'mi/L'),
        ('mpg_uk', 'mpg (UK)'),
        ('mpg_us', 'mpg (US)'),
    ], string='Consumption', default='km_l')
    hourly_consumption_enabled = fields.Boolean(
        string='We have vehicles whose consumption will be calculated in Hours', default=False)
    hourly_consumption_uom = fields.Selection([
        ('gal_uk_hr', 'G (UK)/Hr'),
        ('gal_us_hr', 'G (US)/Hr'),
        ('l_hr', 'L/Hr'),
    ], string='Hourly Consumption', default='l_hr')

    @api.model
    def get_settings_id(self):
        rec = self.search([], limit=1)
        if not rec:
            rec = self.create({})
        return rec.id
