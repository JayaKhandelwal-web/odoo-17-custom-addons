from odoo import models, fields, api


class SimplyFleetVehicleRenewal(models.Model):
    _name = 'simply.fleet.vehicle.renewal'
    _description = 'Vehicle Renewal'
    _order = 'due_date'

    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Asset', required=True)
    task_id = fields.Many2one('simply.fleet.expense.task', string='Expense Task', required=True)
    is_recurring = fields.Boolean(string='Recurring', default=True)
    recurring_interval_days = fields.Integer(string='Recurring Interval (Days)')
    recurring_interval_odometer = fields.Float(string='Recurring Interval (Odo)')
    due_date = fields.Date(string='Due On Date')
    due_odometer = fields.Float(string='Due On Odo')
    last_expense_date = fields.Date(string='Last Expense Date')
    last_expense_odometer = fields.Float(string='Last Expense Odo')
    active = fields.Boolean(default=True)
    notify_before_days = fields.Integer(string='Notify Before (Days)')
    notify_before_odometer = fields.Float(string='Notify Before (Odo)')

    auto_create_expense = fields.Boolean(string='Automatically create expense on renewal date')
    expense_vendor = fields.Char(string='Vendor')
    expense_cost = fields.Float(string='Cost')
    expense_transaction_type_id = fields.Many2one('simply.fleet.transaction.type', string='Transaction Type')
    expense_card_number = fields.Char(string='Card Number')
    expense_comments = fields.Text(string='Comments')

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
