from odoo import models, fields, api


class SimplyFleetWorkOrderSettings(models.Model):
    _name = 'simply.fleet.work.order.settings'
    _description = 'Work Order Settings'

    time_tracking_mode = fields.Selection([
        ('timer', 'Timer Mode'),
        ('manual', 'Manual Entry'),
    ], string='Time Tracking Mode', default='timer')

    @api.model
    def get_settings_id(self):
        rec = self.search([], limit=1)
        if not rec:
            rec = self.create({})
        return rec.id
