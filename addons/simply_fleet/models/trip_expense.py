from odoo import models, fields, api


class SimplyFleetTripExpense(models.Model):
    _name = 'simply.fleet.trip.expense'
    _description = 'Vehicle Trip Expense'
    _order = 'datetime desc'

    trip_id = fields.Many2one(
        'simply.fleet.trip',
        string='Trip',
        required=True,
        ondelete='cascade',
    )
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Asset',
        required=True,
    )
    datetime = fields.Datetime(string='Date and Time', required=True)
    odometer = fields.Float(string='Odometer', digits=(10, 1))
    no_mileage = fields.Boolean(string="I don't want to enter the mileage")
    driver_id = fields.Many2one(
        'hr.employee',
        string='Expense By',
    )
    vendor = fields.Char(string='Vendor')
    line_ids = fields.One2many(
        'simply.fleet.trip.expense.line',
        'expense_id',
        string='Expenses',
    )
    tax = fields.Float(string='Tax')
    discount = fields.Float(string='Discount')
    subtotal = fields.Float(string='Subtotal', compute='_compute_totals', store=True)
    grand_total = fields.Float(string='Grand Total', compute='_compute_totals', store=True)
    transaction_type_id = fields.Many2one(
        'simply.fleet.transaction.type',
        string='Transaction Type',
    )
    card_number = fields.Char(string='Card Number')
    notes = fields.Text(string='Comments')
    attachment_ids = fields.Many2many('ir.attachment', string='Attachments')

    @api.depends('line_ids.total', 'tax', 'discount')
    def _compute_totals(self):
        for rec in self:
            rec.subtotal = sum(rec.line_ids.mapped('total'))
            rec.grand_total = rec.subtotal + (rec.tax or 0.0) - (rec.discount or 0.0)


class SimplyFleetTripExpenseLine(models.Model):
    _name = 'simply.fleet.trip.expense.line'
    _description = 'Vehicle Trip Expense Line'

    expense_id = fields.Many2one(
        'simply.fleet.trip.expense',
        string='Expense',
        required=True,
        ondelete='cascade',
    )
    task_name = fields.Char(string='Task Name', required=True)
    total = fields.Float(string='Total')
