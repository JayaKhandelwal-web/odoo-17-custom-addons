import logging
from odoo import models, api
from odoo.tools.image import image_process

_logger = logging.getLogger(__name__)

FLEET_MODELS = {
    'simply.fleet.vehicle.service.line',
    'simply.fleet.vehicle.service',
}


class IrAttachment(models.Model):
    _inherit = 'ir.attachment'

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if (
                vals.get('res_model') in FLEET_MODELS
                and vals.get('datas')
                and (vals.get('mimetype', '') or '').startswith('image/')
            ):
                try:
                    vals['datas'] = image_process(
                        vals['datas'], size=(1920, 1080), quality=85
                    )
                except Exception:
                    _logger.warning(
                        'Fleet attachment: image compression failed for %s',
                        vals.get('name'), exc_info=True
                    )
        return super().create(vals_list)
