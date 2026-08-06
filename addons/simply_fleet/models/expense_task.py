from odoo import models, fields


class SimplyFleetExpenseTask(models.Model):
    _name = 'simply.fleet.expense.task'
    _description = 'Expense Task'
    _order = 'name'

    name = fields.Char(string='Expense Task Name', required=True)
    active = fields.Boolean(default=True)
