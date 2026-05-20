from odoo import models, fields, api


class TaskPhotoWizard(models.TransientModel):
    _name = 'simply.fleet.task.photo.wizard'
    _description = 'Task Photo Upload'

    service_line_id = fields.Many2one('simply.fleet.vehicle.service.line', required=True)
    photo_ids = fields.Many2many(
        related='service_line_id.photo_ids',
        readonly=False,
        string='Photos'
    )
    current_index = fields.Integer(default=0)
    current_image = fields.Binary(compute='_compute_slide', store=False)
    position_label = fields.Char(compute='_compute_slide', store=False)
    has_prev = fields.Boolean(compute='_compute_slide', store=False)
    has_next = fields.Boolean(compute='_compute_slide', store=False)

    @api.depends('photo_ids', 'current_index')
    def _compute_slide(self):
        for rec in self:
            photos = rec.photo_ids
            count = len(photos)
            idx = max(0, min(rec.current_index, count - 1)) if count else 0
            rec.current_image = photos[idx].datas if count else False
            rec.position_label = f"{idx + 1} / {count}" if count else "0 / 0"
            rec.has_prev = idx > 0
            rec.has_next = idx < count - 1

    def _reopen_slider(self):
        return {
            'type': 'ir.actions.act_window',
            'res_model': self._name,
            'view_mode': 'form',
            'res_id': self.id,
            'views': [(self.env.ref('simply_fleet.view_task_photo_gallery_form').id, 'form')],
            'target': 'new',
        }

    def action_prev(self):
        self.ensure_one()
        self.write({'current_index': max(0, self.current_index - 1)})
        return self._reopen_slider()

    def action_next(self):
        self.ensure_one()
        self.write({'current_index': min(len(self.photo_ids) - 1, self.current_index + 1)})
        return self._reopen_slider()

    def action_done(self):
        return {'type': 'ir.actions.act_window_close'}

    def action_manage_photos(self):
        return {
            'type': 'ir.actions.act_window',
            'name': 'Manage Photos',
            'res_model': self._name,
            'view_mode': 'form',
            'res_id': self.id,
            'views': [(self.env.ref('simply_fleet.view_task_photo_wizard_form').id, 'form')],
            'target': 'new',
        }
