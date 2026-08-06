from odoo import models, fields, api


class SimplyFleetExpenseTask(models.Model):
    _name = 'simply.fleet.expense.task'
    _description = 'Expense Task'
    _order = 'name'

    name = fields.Char(string='Expense Task Name', required=True)
    active = fields.Boolean(default=True)
    comments = fields.Text(string='Comments')
    is_recurring = fields.Boolean(string='Recurring Task', default=False)
    apply_to_all = fields.Boolean(string='Apply to All Vehicles', default=True)
    vehicle_ids = fields.Many2many(
        'simply.fleet.vehicle',
        'expense_task_vehicle_rel',
        'task_id',
        'vehicle_id',
        string='Vehicles'
    )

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
