from odoo import api, models


class KredilyPerformance(models.AbstractModel):
    _name = 'kredily.performance'
    _description = 'Kredily Performance (PMS 2.0) status'

    @api.model
    def status(self):
        """PMS 2.0 is an add-on. Until it is enabled for the company (system parameter
        kredily.pms_enabled = 1) the screen shows the same notice as the original Kredily."""
        enabled = self.env['ir.config_parameter'].sudo().get_param('kredily.pms_enabled') in ('1', 'True', 'true')
        return {'enabled': enabled}
