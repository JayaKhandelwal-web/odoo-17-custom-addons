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

    # Standard tasks (names taken from the reference app's Expense Tasks list,
    # leaving out its test entries and vehicle-specific ones). is_recurring marks
    # the compliance documents that renew on a schedule.
    _SF_STANDARD_TASKS = (
        ('Insurance', True), ('Permit', True), ('PUC', True),
        ('Fitness Certificate', True), ('Registration', True),
        ('Toll', False), ('Parking', False), ('Parking Ticket', False),
        ('Fine', False), ('Speeding', False), ('Ticket', False),
        ('Battery Replacement', False), ('Air Filter Replacement', False),
        ('Alternator Repair', False), ('Brake Line Repair', False),
        ('Diesel Pump Repair', False), ('Injector Repairing', False),
        ('Radiator Repair / Service', False), ('Engine Repair Labour Charges', False),
        ('Clutch Repair Labour Charges', False), ('Denting And Painting Charges', False),
        ('Headlight', False), ('Headlight Bulb', False), ('Side Glass', False),
        ('Labour Charges', False),
    )

    @api.model
    def _sf_ensure_standard_tasks(self):
        """Seed the standard tasks, but only on a database that has none yet,
        so existing data is never added to or duplicated."""
        if self.sudo().with_context(active_test=False).search_count([]):
            return True
        self.sudo().create([
            {'name': name, 'is_recurring': rec, 'apply_to_all': True}
            for name, rec in self._SF_STANDARD_TASKS
        ])
        return True
