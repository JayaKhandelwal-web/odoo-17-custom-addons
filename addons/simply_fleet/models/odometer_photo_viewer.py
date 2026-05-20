from odoo import models, fields


class OdometerPhotoViewer(models.TransientModel):
    _name = 'simply.fleet.odometer.viewer'
    _description = 'Fleet Photo Viewer'

    service_id = fields.Many2one('simply.fleet.vehicle.service')
    service_line_id = fields.Many2one('simply.fleet.vehicle.service.line')
    attachment_id = fields.Many2one('ir.attachment')
    image_data = fields.Binary(related='attachment_id.datas', string='Photo')

    def action_remove(self):
        self.ensure_one()
        if self.service_id and self.attachment_id:
            self.service_id.odometer_attachment_ids = [(3, self.attachment_id.id)]
        elif self.service_line_id and self.attachment_id:
            self.service_line_id.photo_ids = [(3, self.attachment_id.id)]
        return {'type': 'ir.actions.act_window_close'}
