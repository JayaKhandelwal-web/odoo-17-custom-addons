from odoo import models, fields, api
from odoo.exceptions import ValidationError
from datetime import datetime


class VehicleServiceLine(models.Model):
    _name = 'simply.fleet.vehicle.service.line'
    _description = 'Vehicle Service Line'

    service_id = fields.Many2one(
        'simply.fleet.vehicle.service',
        required=True,
        ondelete='cascade'
    )
    task_id = fields.Many2one('simply.fleet.service.task', string='Task Name', required=True)
    task_name = fields.Char(string='Task Name')
    currency_id = fields.Many2one(related='service_id.currency_id', store=True)
    parts_cost = fields.Monetary(string='Parts', currency_field='currency_id')
    labor_cost = fields.Monetary(string='Labor', currency_field='currency_id')
    total_cost = fields.Monetary(
        string='Total',
        compute='_compute_total_cost',
        store=True,
        currency_field='currency_id'
    )

    photo_ids = fields.Many2many(
        'ir.attachment',
        'fleet_service_line_photo_rel',
        'line_id',
        'attachment_id',
        string='Task Photos'
    )
    has_task_photo = fields.Boolean(compute='_compute_has_task_photo', store=False)

    note = fields.Text(string='Note')
    part_product_ids = fields.Many2many(
        'product.product',
        'fleet_service_line_part_rel',
        'line_id',
        'product_id',
        string='Parts'
    )

    @api.depends('parts_cost', 'labor_cost')
    def _compute_total_cost(self):
        for line in self:
            line.total_cost = line.parts_cost + line.labor_cost

    @api.depends('photo_ids')
    def _compute_has_task_photo(self):
        for rec in self:
            rec.has_task_photo = bool(rec.photo_ids)

    def action_upload_task_photo(self):
        self.ensure_one()
        return {
            'type': 'ir.actions.client',
            'tag': 'simply_fleet_task_photo_upload',
            'params': {'line_id': self.id},
        }

    def action_view_task_photos(self):
        self.ensure_one()
        if not self.photo_ids:
            return
        wizard = self.env['simply.fleet.task.photo.wizard'].create({
            'service_line_id': self.id,
        })
        return {
            'type': 'ir.actions.act_window',
            'name': f'Photos — {self.task_id.name}',
            'res_model': 'simply.fleet.task.photo.wizard',
            'view_mode': 'form',
            'res_id': wizard.id,
            'views': [(self.env.ref('simply_fleet.view_task_photo_gallery_form').id, 'form')],
            'target': 'new',
        }

    @api.onchange('task_id')
    def _onchange_task_id(self):
        if self.task_id:
            self.task_name = self.task_id.name


class VehicleService(models.Model):
    _name = 'simply.fleet.vehicle.service'
    _description = 'Vehicle Service Record'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'service_date desc'

    name = fields.Char(string='Reference', readonly=True, copy=False, default='New')
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Asset',
        required=True,
        ondelete='cascade',
        tracking=True
    )
    last_odometer_display = fields.Char(
        string='Last Odometer',
        compute='_compute_last_odometer',
        store=False
    )
    odometer_at_service = fields.Float(string='Odometer', required=True, tracking=True)
    odometer_attachment_ids = fields.Many2many(
        'ir.attachment',
        'fleet_service_odometer_att_rel',
        'service_id',
        'attachment_id',
        string='Odometer Photo'
    )
    has_odometer_photo = fields.Boolean(compute='_compute_has_odometer_photo', store=False)
    service_date = fields.Date(
        string='Service Date',
        required=True,
        default=fields.Date.today,
        tracking=True
    )
    service_time = fields.Char(
        string='Service Time',
        default=lambda self: datetime.now().strftime('%I:%M %p')
    )
    serviced_by_id = fields.Many2one(
        'res.users',
        string='Serviced By',
        default=lambda self: self.env.user,
        tracking=True
    )
    is_backdated = fields.Boolean(compute='_compute_is_backdated', store=False)
    service_station = fields.Char(
        string='Service Station',
        tracking=True
    )

    # Service task lines
    service_line_ids = fields.One2many(
        'simply.fleet.vehicle.service.line',
        'service_id',
        string='Service Tasks'
    )
    template_id = fields.Many2one(
        'simply.fleet.service.template',
        string='Apply or Create a Template',
        store=False
    )

    # Financial
    currency_id = fields.Many2one(
        'res.currency',
        default=lambda self: self.env.company.currency_id
    )
    parts_total = fields.Monetary(
        string='Parts Total',
        compute='_compute_totals',
        store=True,
        currency_field='currency_id'
    )
    labor_total = fields.Monetary(
        string='Labor Total',
        compute='_compute_totals',
        store=True,
        currency_field='currency_id'
    )
    subtotal = fields.Monetary(
        string='Subtotal',
        compute='_compute_totals',
        store=True,
        currency_field='currency_id'
    )
    discount = fields.Monetary(
        string='Discount',
        currency_field='currency_id',
        tracking=True
    )
    tax_amount = fields.Monetary(
        string='Tax',
        currency_field='currency_id',
        tracking=True
    )
    grand_total = fields.Monetary(
        string='Grand Total',
        compute='_compute_totals',
        store=True,
        currency_field='currency_id'
    )

    # Duration & Payment
    total_duration = fields.Float(string='Total Duration (hrs)')
    transaction_type = fields.Selection([
        ('cash', 'Cash'),
        ('debit_card', 'Debit Card'),
        ('credit_card', 'Credit Card'),
        ('check', 'Check'),
    ], string='Transaction Type', tracking=True)
    card_number = fields.Char(string='Card Number (Last 4 digits)', size=4)

    notes = fields.Text(string='Comments')
    attachment_ids = fields.Many2many(
        'ir.attachment',
        'fleet_service_attachment_rel',
        'service_id',
        'attachment_id',
        string='Attachments'
    )
    task_attachment_count = fields.Integer(
        compute='_compute_task_attachment_count',
        string='Photos'
    )
    service_task_display = fields.Char(
        string='Service Task',
        compute='_compute_service_task_display',
        store=False
    )
    state = fields.Selection([
        ('scheduled', 'Scheduled'),
        ('done', 'Done'),
        ('cancelled', 'Cancelled'),
    ], string='Status', default='scheduled', tracking=True)

    # Kept for backward compatibility
    next_service_date = fields.Date(string='Next Service Date', tracking=True)
    next_service_odometer = fields.Float(string='Next Service Odometer (km)')
    service_provider = fields.Char(string='Service Provider / Garage')

    @api.depends('odometer_attachment_ids')
    def _compute_has_odometer_photo(self):
        for rec in self:
            rec.has_odometer_photo = bool(rec.odometer_attachment_ids)

    @api.depends('service_date')
    def _compute_is_backdated(self):
        today = fields.Date.today()
        for rec in self:
            rec.is_backdated = bool(rec.service_date and rec.service_date < today)

    def _check_odometer_photo(self):
        for rec in self:
            if not rec.odometer_attachment_ids:
                raise ValidationError("Odometer Photo is mandatory. Please upload at least one photo before marking as Done.")

    @api.constrains('odometer_at_service', 'vehicle_id')
    def _check_odometer(self):
        for rec in self:
            if not rec.vehicle_id or not rec.odometer_at_service:
                continue
            service_date = rec.service_date or fields.Date.today()
            # Only compare against records on or before this service date
            last_fuel = self.env['simply.fleet.fuel.log'].search([
                ('vehicle_id', '=', rec.vehicle_id.id),
                ('date', '<=', service_date),
            ], limit=1, order='datetime desc, id desc')
            last_service = self.env['simply.fleet.vehicle.service'].search([
                ('vehicle_id', '=', rec.vehicle_id.id),
                ('id', '!=', rec.id),
                ('state', '!=', 'cancelled'),
                ('service_date', '<=', service_date),
            ], limit=1, order='service_date desc, id desc')
            min_odo = max(
                last_fuel.odometer if last_fuel else 0,
                last_service.odometer_at_service if last_service else 0,
            )
            if min_odo and rec.odometer_at_service < min_odo:
                raise ValidationError(
                    f"Odometer reading ({rec.odometer_at_service:,.2f} km) cannot be less than "
                    f"the last recorded odometer on this date ({min_odo:,.2f} km)."
                )

    @api.depends('vehicle_id')
    def _compute_last_odometer(self):
        for rec in self:
            if rec.vehicle_id:
                last_log = self.env['simply.fleet.fuel.log'].search([
                    ('vehicle_id', '=', rec.vehicle_id.id)
                ], limit=1, order='datetime desc')
                if last_log:
                    dt_str = last_log.datetime.strftime('%b %d, %Y')
                    rec.last_odometer_display = f"Last Odo: {last_log.odometer:,.2f} Km (Dt: {dt_str})"
                else:
                    rec.last_odometer_display = ''
            else:
                rec.last_odometer_display = ''

    @api.depends(
        'service_line_ids.parts_cost',
        'service_line_ids.labor_cost',
        'service_line_ids.total_cost',
        'discount', 'tax_amount'
    )
    def _compute_totals(self):
        for rec in self:
            rec.parts_total = sum(rec.service_line_ids.mapped('parts_cost'))
            rec.labor_total = sum(rec.service_line_ids.mapped('labor_cost'))
            rec.subtotal = rec.parts_total + rec.labor_total
            rec.grand_total = rec.subtotal - rec.discount

    @api.onchange('template_id')
    def _onchange_template_id(self):
        if self.template_id:
            new_lines = []
            for line in self.template_id.task_line_ids.sorted('sequence'):
                new_lines.append((0, 0, {
                    'task_id': line.task_id.id,
                    'task_name': line.task_id.name,
                    'parts_cost': 0.0,
                    'labor_cost': 0.0,
                }))
            self.service_line_ids = [(5, 0, 0)] + new_lines
            self.template_id = False

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get('name') or vals['name'] == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('simply.fleet.service') or 'New'
        return super().create(vals_list)

    def _compute_task_attachment_count(self):
        for rec in self:
            rec.task_attachment_count = sum(len(l.photo_ids) for l in rec.service_line_ids)

    @api.depends('service_line_ids.task_id', 'service_line_ids.task_name')
    def _compute_service_task_display(self):
        for rec in self:
            names = [l.task_id.name or l.task_name for l in rec.service_line_ids if (l.task_id.name or l.task_name)]
            rec.service_task_display = ', '.join(names)

    def action_view_task_attachments(self):
        self.ensure_one()
        photo_ids = self.service_line_ids.mapped('photo_ids').ids
        return {
            'type': 'ir.actions.act_window',
            'name': 'Service Photos',
            'res_model': 'ir.attachment',
            'view_mode': 'kanban,tree,form',
            'domain': [('id', 'in', photo_ids)],
            'target': 'current',
        }

    def action_view_odometer_photos(self):
        self.ensure_one()
        attachments = self.odometer_attachment_ids
        if not attachments:
            return
        wizard = self.env['simply.fleet.odometer.viewer'].create({
            'service_id': self.id,
            'attachment_id': attachments[0].id,
        })
        return {
            'type': 'ir.actions.act_window',
            'name': 'Odometer Photo',
            'res_model': 'simply.fleet.odometer.viewer',
            'view_mode': 'form',
            'res_id': wizard.id,
            'target': 'new',
        }

    def action_mark_done(self):
        self._check_odometer_photo()
        self.write({'state': 'done'})

    def action_reschedule(self):
        self.write({'state': 'scheduled'})

    def action_cancel(self):
        self.write({'state': 'cancelled'})
