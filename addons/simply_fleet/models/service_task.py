from odoo import models, fields, api


class FleetServiceTaskCategory(models.Model):
    _name = 'simply.fleet.service.task.category'
    _description = 'Service Task Category'
    _order = 'name'

    name = fields.Char(string='Category Name', required=True)
    active = fields.Boolean(default=True)


class FleetServiceTask(models.Model):
    _name = 'simply.fleet.service.task'
    _description = 'Service Task'
    _order = 'name'

    name = fields.Char(string='Service Task Name', required=True)
    category_id = fields.Many2one(
        'simply.fleet.service.task.category',
        string='Service Task Category'
    )
    comments = fields.Text(string='Comments')
    is_recurring = fields.Boolean(string='Recurring Task', default=False)
    apply_to_all = fields.Boolean(string='Apply to All Vehicles', default=True)
    vehicle_ids = fields.Many2many(
        'simply.fleet.vehicle',
        'service_task_vehicle_rel',
        'task_id',
        'vehicle_id',
        string='Vehicles'
    )
    estimated_labor_hours = fields.Integer(string='Hours', default=0)
    estimated_labor_minutes = fields.Integer(string='Minutes', default=0)
    suggested_part_ids = fields.One2many(
        'simply.fleet.service.task.part',
        'task_id',
        string='Suggested Parts'
    )
    active = fields.Boolean(default=True)

    vehicle_display = fields.Char(
        string='Vehicles',
        compute='_compute_vehicle_display',
        store=False
    )

    @api.depends('apply_to_all', 'vehicle_ids')
    def _compute_vehicle_display(self):
        for rec in self:
            if rec.apply_to_all:
                rec.vehicle_display = 'All'
            elif rec.vehicle_ids:
                rec.vehicle_display = ', '.join(rec.vehicle_ids.mapped('name'))
            else:
                rec.vehicle_display = '—'


class FleetServiceTaskPart(models.Model):
    _name = 'simply.fleet.service.task.part'
    _description = 'Service Task Suggested Part'

    task_id = fields.Many2one(
        'simply.fleet.service.task',
        required=True,
        ondelete='cascade'
    )
    product_id = fields.Many2one('product.product', string='Part', required=True)
    quantity = fields.Float(string='Quantity', default=1.0)
    uom_id = fields.Many2one(
        related='product_id.uom_id',
        string='Unit',
        readonly=True
    )
