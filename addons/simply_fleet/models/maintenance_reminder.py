from odoo import models, fields, api


class SimplyFleetMaintenanceReminder(models.Model):
    _name = 'simply.fleet.maintenance.reminder'
    _description = 'Maintenance Reminder'
    _order = 'due_date'

    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Asset', required=True)
    task_id = fields.Many2one('simply.fleet.service.task', string='Task', required=True)
    is_recurring = fields.Boolean(string='Recurring', default=True)
    recurring_interval_days = fields.Integer(string='Recurring Interval (Days)')
    recurring_interval_odometer = fields.Float(string='Recurring Interval (Odo)')
    due_date = fields.Date(string='Due On Date')
    due_odometer = fields.Float(string='Due On Odo')
    last_serviced_date = fields.Date(string='Last Serviced Date')
    last_serviced_odometer = fields.Float(string='Last Serviced Odo')
    active = fields.Boolean(default=True)
    auto_create_work_order = fields.Boolean(string='Automatically create work order(s) when service is due')
    work_order_technician_id = fields.Many2one('res.users', string='Assigned Technician')
    work_order_priority = fields.Selection([
        ('low', 'Low'),
        ('medium', 'Medium'),
        ('high', 'High'),
    ], string='Work Order Priority')
    work_order_instructions = fields.Text(string='Instructions for the Work Order')
    notify_before_days = fields.Integer(string='Notify Before (Days)')
    notify_before_odometer = fields.Float(string='Notify Before (Odo)')

    is_overdue = fields.Boolean(string='Overdue', compute='_compute_status', store=False)
    status_days = fields.Integer(string='Status Days', compute='_compute_status', store=False)

    @api.depends('due_date')
    def _compute_status(self):
        today = fields.Date.today()
        for rec in self:
            if rec.due_date:
                delta = (today - rec.due_date).days
                rec.is_overdue = delta > 0
                rec.status_days = abs(delta)
            else:
                rec.is_overdue = False
                rec.status_days = 0
