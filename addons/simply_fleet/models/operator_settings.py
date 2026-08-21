from odoo import models, fields, api


class SimplyFleetOperatorSettings(models.Model):
    _name = 'simply.fleet.operator.settings'
    _description = 'Driver/Operator Settings'

    mileage_required = fields.Boolean(
        string="Drivers/Operators must fill in the vehicle's mileage daily", default=False)
    start_reminder_time = fields.Char(string='Starting Mileage Reminder Time', default='00:00')
    end_reminder_time = fields.Char(string='Ending Mileage Reminder Time', default='00:00')

    @api.model
    def get_settings_id(self):
        rec = self.search([], limit=1)
        if not rec:
            rec = self.create({})
        return rec.id
