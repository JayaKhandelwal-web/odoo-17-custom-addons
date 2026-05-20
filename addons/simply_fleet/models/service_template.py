from odoo import models, fields, api


class FleetServiceTemplate(models.Model):
    _name = 'simply.fleet.service.template'
    _description = 'Service Maintenance Template'
    _order = 'name'

    name = fields.Char(string='Template Name', required=True)
    task_line_ids = fields.One2many(
        'simply.fleet.service.template.line',
        'template_id',
        string='Task Sequence'
    )
    task_count = fields.Integer(compute='_compute_task_count', string='Tasks')

    @api.depends('task_line_ids')
    def _compute_task_count(self):
        for rec in self:
            rec.task_count = len(rec.task_line_ids)


class FleetServiceTemplateLine(models.Model):
    _name = 'simply.fleet.service.template.line'
    _description = 'Service Template Line'
    _order = 'sequence, id'

    template_id = fields.Many2one(
        'simply.fleet.service.template',
        required=True,
        ondelete='cascade'
    )
    sequence = fields.Integer(default=10)
    task_id = fields.Many2one(
        'simply.fleet.service.task',
        string='Service Task Name',
        required=True
    )
    suggested_parts = fields.Char(
        string='Suggested Parts',
        compute='_compute_task_info',
        store=False
    )
    labor_time = fields.Char(
        string='Est. Labor Time',
        compute='_compute_task_info',
        store=False
    )

    @api.depends('task_id')
    def _compute_task_info(self):
        for line in self:
            if line.task_id:
                parts = line.task_id.suggested_part_ids
                line.suggested_parts = ', '.join(
                    parts.mapped('product_id.name')
                ) if parts else '—'
                h = line.task_id.estimated_labor_hours
                m = line.task_id.estimated_labor_minutes
                line.labor_time = f"{h}h {m}m" if (h or m) else '—'
            else:
                line.suggested_parts = ''
                line.labor_time = ''
