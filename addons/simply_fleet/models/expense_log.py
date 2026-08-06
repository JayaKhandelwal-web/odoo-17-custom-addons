from odoo import models, fields, api


class SimplyFleetExpenseLog(models.Model):
    _name = 'simply.fleet.expense.log'
    _description = 'Vehicle Expense Log'
    _order = 'datetime desc, id desc'

    name = fields.Char(string='Reference', readonly=True, copy=False, default='New')
    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Vehicle', required=True)
    datetime = fields.Datetime(string='Date and Time', required=True)
    odometer = fields.Float(string='Odometer', digits=(10, 1))
    no_mileage = fields.Boolean(string="I don't want to enter the mileage")
    driver_id = fields.Many2one('hr.employee', string='Expense By')
    vendor = fields.Char(string='Vendor')
    line_ids = fields.One2many('simply.fleet.expense.log.line', 'expense_id', string='Expenses')
    task_names_display = fields.Char(string='Expense Task', compute='_compute_task_names_display', store=True)
    tax = fields.Float(string='Tax')
    discount = fields.Float(string='Discount')
    subtotal = fields.Float(string='Subtotal', compute='_compute_totals', store=True)
    grand_total = fields.Float(string='Grand Total', compute='_compute_totals', store=True)
    transaction_type_id = fields.Many2one('simply.fleet.transaction.type', string='Transaction Type')
    card_number = fields.Char(string='Card Number')
    notes = fields.Text(string='Comments')
    attachment_ids = fields.Many2many('ir.attachment', string='Attachments')

    @api.depends('line_ids.total', 'tax', 'discount')
    def _compute_totals(self):
        for rec in self:
            rec.subtotal = sum(rec.line_ids.mapped('total'))
            rec.grand_total = rec.subtotal + (rec.tax or 0.0) - (rec.discount or 0.0)

    @api.depends('line_ids.task_name')
    def _compute_task_names_display(self):
        for rec in self:
            rec.task_names_display = ', '.join(rec.line_ids.mapped('task_name')) or ''

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('simply.fleet.expense.log') or 'New'
        return super().create(vals_list)


class SimplyFleetExpenseLogLine(models.Model):
    _name = 'simply.fleet.expense.log.line'
    _description = 'Vehicle Expense Log Line'

    expense_id = fields.Many2one('simply.fleet.expense.log', string='Expense', required=True, ondelete='cascade')
    task_name = fields.Char(string='Task Name', required=True)
    total = fields.Float(string='Total')
