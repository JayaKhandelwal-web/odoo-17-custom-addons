from odoo import models, fields, api, _
from odoo.exceptions import UserError, ValidationError
from datetime import datetime
from dateutil.relativedelta import relativedelta

class InspectionTask(models.Model):
    _name = 'simply.fleet.inspection.task'
    _description = 'Inspection Task'
    _order = 'name'

    name = fields.Char(string='Inspection Task', required=True)
    has_pass_fail = fields.Boolean(string='Pass/Fail', default=False,
        help='Lets the driver/inspector mark this task as Pass or Fail. '
             'If marked as Fail, the driver/inspector must enter a reason for failure.')
    pass_fail_mandatory = fields.Selection([
        ('optional', 'Optional'),
        ('mandatory', 'Mandatory'),
    ], string='Pass/Fail', default='mandatory',
        help='If Mandatory, the driver/inspector must complete Pass/Fail before submitting.')
    has_info = fields.Boolean(string='Info', default=False,
        help='Lets the driver/inspector enter a value for this task. '
             'E.g. for Tyre Pressure you may want the PSI value recorded.')
    has_photo = fields.Boolean(string='Photo', default=False,
        help='Lets the driver/inspector click an image while inspecting this task.')
    photo_mandatory = fields.Selection([
        ('optional', 'Optional'),
        ('mandatory', 'Mandatory'),
    ], string='Photo', default='mandatory',
        help='If Mandatory, the driver/inspector must attach a photo before submitting.')
    instructions = fields.Text(string='Instructions to the Driver/Inspector',
        help='Optional instructions shown to the driver or inspector on the mobile app.')
    active = fields.Boolean(default=True)

    associated_template_ids = fields.Many2many(
        'simply.fleet.inspection.template',
        'inspection_form_task_selection_rel',
        'task_id', 'template_id',
        string='Associated Forms',
    )
    associated_form_count = fields.Integer(
        compute='_compute_associated_form_count', string='Associated Forms')

    @api.depends('associated_template_ids')
    def _compute_associated_form_count(self):
        for task in self:
            task.associated_form_count = len(task.associated_template_ids)

    @api.constrains('has_pass_fail', 'has_info', 'has_photo')
    def _check_at_least_one_action(self):
        for task in self:
            if not (task.has_pass_fail or task.has_info or task.has_photo):
                raise ValidationError(_('Atleast one action is required.'))


class VehicleInspection(models.Model):
    _name = 'simply.fleet.vehicle.inspection'
    _description = 'Vehicle Inspection'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'inspection_date desc'

    name = fields.Char(string='Reference', required=True, copy=False, 
                      readonly=True, default='New', tracking=True)
    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Vehicle', required=True, tracking=True)
    inspection_template_id = fields.Many2one('simply.fleet.inspection.template', 
                                           string='Inspection Template', tracking=True)
    inspection_date = fields.Date(string='Inspection Date',
                                default=fields.Date.today, required=True, tracking=True)
    start_time = fields.Char(string='Start Time', tracking=True,
                            help='Time in HH:MM format (e.g., 03:51 PM)')
    end_time = fields.Char(string='End Time', tracking=True,
                          help='Time in HH:MM format (e.g., 04:30 PM)')
    inspector_id = fields.Many2one('res.users', string='Inspector',
                                  default=lambda self: self.env.user, tracking=True)
    
    # Overall Status - Removed 'failed' option
    state = fields.Selection([
        ('draft', 'Draft'),
        ('in_progress', 'In Progress'),
        ('completed', 'Completed')
    ], string='Status', default='draft', tracking=True)

    # Inspection Categories and Checklist
    inspection_line_ids = fields.One2many(
        'simply.fleet.vehicle.inspection.line', 
        'inspection_id', 
        string='Inspection Lines',
        tracking=True
    )

    # Summary Fields
    total_issues = fields.Integer(compute='_compute_issues', store=True)
    critical_issues = fields.Integer(compute='_compute_issues', store=True)
    notes = fields.Text(string='Additional Notes', tracking=True)
    
    # Mileage at Inspection
    # required is not set here: the DB NOT NULL constraint fails on legacy rows
    # with an empty odometer. _check_odometer_required still enforces > 0 on save.
    odometer = fields.Float(string='Odometer Reading', tracking=True)
    odometer_unit = fields.Selection([
        ('kilometers', 'Kilometers'),
        ('miles', 'Miles')
    ], string='Odometer Unit', default='kilometers', tracking=True)
    last_odometer_display = fields.Char(
        string='Last Odometer',
        compute='_compute_last_odometer',
        store=False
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

    @api.constrains('odometer')
    def _check_odometer_required(self):
        # required=True alone doesn't block a Float field left at 0 —
        # Odoo treats 0.0 as a legitimate value, not "empty" — so this
        # explicitly rejects it, unlike required=True on its own.
        for rec in self:
            if not rec.odometer or rec.odometer <= 0:
                raise ValidationError(_('Please enter the Odometer reading before saving.'))

    @api.constrains('odometer', 'vehicle_id')
    def _check_odometer_not_lower_than_previous(self):
        # A vehicle's odometer should only ever increase — reject a new
        # reading that's lower than one already recorded for this vehicle
        # in another inspection.
        for rec in self:
            if not rec.vehicle_id or not rec.odometer:
                continue
            domain = [
                ('vehicle_id', '=', rec.vehicle_id.id),
                ('odometer', '>', rec.odometer),
            ]
            if rec.id:
                domain.append(('id', '!=', rec.id))
            conflicting = self.search(domain, limit=1, order='odometer desc')
            if conflicting:
                dt_str = conflicting.create_date.strftime('%b %d, %Y, %I:%M %p')
                raise ValidationError(_(
                    'You cannot enter %s. A record with %s exists on %s in Inspection Submissions.'
                ) % (rec.odometer, conflicting.odometer, dt_str))

    # Documents and Images
    inspection_document_ids = fields.Many2many(
        'ir.attachment',
        'vehicle_inspection_attachment_rel',
        'inspection_id',
        'attachment_id',
        string='Documents'
    )
    signature = fields.Binary(
        string='Signature',
        help='Inspector/driver signature captured on submission, required when the '
             'Inspection Form has "Signature is mandatory during submission" checked.'
    )

    @api.model
    def create(self, vals):
        if vals.get('name', 'New') == 'New':
            vals['name'] = self.env['ir.sequence'].next_by_code(
                'simply.fleet.vehicle.inspection'
            ) or 'New'
        
        # If template is provided during creation, prepare inspection lines
        template_id = vals.get('inspection_template_id')
        if template_id:
            template = self.env['simply.fleet.inspection.template'].browse(template_id)
            lines = []
            for template_line in template.template_line_ids:
                lines.append((0, 0, {
                    'sequence': template_line.sequence,
                    'task_id': template_line.task_id.id,
                }))
            vals['inspection_line_ids'] = lines
            
        return super(VehicleInspection, self).create(vals)

    def write(self, vals):
        # If template is changed through write method, handle line updates
        if 'inspection_template_id' in vals and self.state == 'draft':
            template_id = vals['inspection_template_id']
            if template_id:
                template = self.env['simply.fleet.inspection.template'].browse(template_id)
                lines = [(5, 0, 0)]  # Clear existing lines
                for template_line in template.template_line_ids:
                    lines.append((0, 0, {
                        'sequence': template_line.sequence,
                        'task_id': template_line.task_id.id,
                    }))
                vals['inspection_line_ids'] = lines
        
        return super(VehicleInspection, self).write(vals)

    @api.depends('inspection_line_ids', 'inspection_line_ids.pass_fail_result')
    def _compute_issues(self):
        for record in self:
            failed = record.inspection_line_ids.filtered(lambda x: x.pass_fail_result == 'fail')
            record.total_issues = len(failed)
            record.critical_issues = len(failed)

    @api.onchange('inspection_template_id')
    def _onchange_inspection_template(self):
        """When template is changed, load its items into inspection lines"""
        if self.inspection_template_id and self.state == 'draft':
            # Clear existing lines
            self.inspection_line_ids = [(5, 0, 0)]
            
            # Create new lines from template
            lines = []
            for template_line in self.inspection_template_id.template_line_ids:
                lines.append((0, 0, {
                    'sequence': template_line.sequence,
                    'task_id': template_line.task_id.id,
                }))
            self.inspection_line_ids = lines

    def action_start_inspection(self):
        """Start the inspection process"""
        if not self.inspection_line_ids and self.inspection_template_id:
            self.load_template_items()
        self.write({'state': 'in_progress'})

    def action_complete_inspection(self):
        """Complete the inspection"""
        if not self.inspection_line_ids:
            raise UserError(_('You cannot complete an inspection without any inspection items.'))

        # Check mandatory pass/fail tasks are filled
        mandatory_incomplete = self.inspection_line_ids.filtered(
            lambda x: x.task_id.has_pass_fail
            and x.task_id.pass_fail_mandatory == 'mandatory'
            and not x.pass_fail_result
        )
        if mandatory_incomplete:
            task_names = ', '.join(mandatory_incomplete.mapped('task_id.name'))
            raise UserError(_(
                'Please complete all mandatory Pass/Fail tasks before finishing: %s'
            ) % task_names)

        # Mark as completed
        self.write({'state': 'completed'})

    def action_reset_to_draft(self):
        """Reset inspection to draft state"""
        self.write({'state': 'draft'})

    def load_template_items(self):
        """Load inspection items from the selected template"""
        self.ensure_one()
        if not self.inspection_template_id:
            raise UserError(_('Please select an inspection template first.'))
        
        # Clear existing lines
        self.inspection_line_ids.unlink()
        
        # Create new lines from template
        for template_line in self.inspection_template_id.template_line_ids:
            self.env['simply.fleet.vehicle.inspection.line'].create({
                'inspection_id': self.id,
                'sequence': template_line.sequence,
                'task_id': template_line.task_id.id,
            })
        
        return True


class VehicleInspectionLine(models.Model):
    _name = 'simply.fleet.vehicle.inspection.line'
    _description = 'Vehicle Inspection Line'
    _order = 'sequence, id'

    sequence = fields.Integer(string='Sequence', default=10)
    inspection_id = fields.Many2one('simply.fleet.vehicle.inspection',
                                  string='Inspection', required=True,
                                  ondelete='cascade')
    # Link to task library
    task_id = fields.Many2one('simply.fleet.inspection.task', string='Task',
                              ondelete='set null')

    # Pass/Fail result
    pass_fail_result = fields.Selection([
        ('fail', 'Fail'),
        ('pass', 'Pass'),
    ], string='Pass/Fail')
    fail_reason = fields.Text(string='Reason for Failure')

    # Info value
    info_value = fields.Char(string='Value')

    # Photo
    inspection_image_ids = fields.Many2many(
        'ir.attachment',
        'inspection_line_image_rel',
        'inspection_line_id',
        'attachment_id',
        string='Photos',
        domain=[('mimetype', 'ilike', 'image/')],
    )

    notes = fields.Text(string='Notes')

    # Related display fields from task
    task_has_pass_fail = fields.Boolean(related='task_id.has_pass_fail', string='Pass/Fail', store=False)
    task_has_info = fields.Boolean(related='task_id.has_info', string='Info', store=False)
    task_has_photo = fields.Boolean(related='task_id.has_photo', string='Photo', store=False)
    task_pass_fail_mandatory = fields.Selection(related='task_id.pass_fail_mandatory', store=False)
    task_photo_mandatory = fields.Selection(related='task_id.photo_mandatory', store=False)
    task_instructions = fields.Text(related='task_id.instructions', string='Instructions', store=False)


class VehicleInspectionTemplate(models.Model):
    _name = 'simply.fleet.inspection.template'
    _description = 'Vehicle Inspection Form'
    _inherit = ['mail.thread', 'mail.activity.mixin']

    name = fields.Char(string='Inspection Form', required=True, tracking=True)
    description = fields.Char(string='Short Description', tracking=True)
    signature_mandatory = fields.Boolean(
        string='Signature is mandatory during submission',
        default=False, tracking=True,
        help='If checked, the driver/inspector must provide a signature when submitting.'
    )
    odometer_mandatory = fields.Boolean(
        string='Odometer is mandatory during submission',
        default=True, tracking=True,
        help='If checked, the driver/inspector must enter the odometer reading when submitting.'
    )
    active = fields.Boolean(default=True, tracking=True)

    # Many2many for checkbox-based task selection in the UI
    task_ids = fields.Many2many(
        'simply.fleet.inspection.task',
        'inspection_form_task_selection_rel',
        'template_id',
        'task_id',
        string='Inspection Tasks',
        domain="[('active', '=', True)]"
    )

    template_line_ids = fields.One2many(
        'simply.fleet.inspection.template.line',
        'template_id',
        string='Inspection Tasks Order',
        tracking=True
    )

    @api.onchange('task_ids')
    def _onchange_task_ids(self):
        """Sync task_ids checkbox selection → template_line_ids ordered list"""
        # Remember the sequence of existing tasks to preserve user's order
        existing_seq = {line.task_id.id: line.sequence for line in self.template_line_ids if line.task_id}
        new_task_ids = [t.id for t in self.task_ids]

        lines = [(5, 0, 0)]  # clear all
        seq = 10
        for task_id in new_task_ids:
            lines.append((0, 0, {
                'task_id': task_id,
                'sequence': existing_seq.get(task_id, seq),
            }))
            seq += 10
        self.template_line_ids = lines

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for record in records:
            # On create, if task_ids were set but no template_line_ids, build them
            if record.task_ids and not record.template_line_ids:
                seq = 10
                for task in record.task_ids:
                    record.template_line_ids.create({
                        'template_id': record.id,
                        'task_id': task.id,
                        'sequence': seq,
                    })
                    seq += 10
            # If template_line_ids were set, sync back to task_ids
            elif record.template_line_ids and not record.task_ids:
                record.task_ids = record.template_line_ids.mapped('task_id')
        return records

    def write(self, vals):
        result = super().write(vals)
        if 'task_ids' in vals:
            for record in self:
                current_task_ids = set(record.template_line_ids.mapped('task_id.id'))
                selected_task_ids = set(record.task_ids.ids)
                # Add missing
                max_seq = max(record.template_line_ids.mapped('sequence') or [0])
                for task in record.task_ids:
                    if task.id not in current_task_ids:
                        max_seq += 10
                        record.template_line_ids.create({
                            'template_id': record.id,
                            'task_id': task.id,
                            'sequence': max_seq,
                        })
                # Remove deselected
                record.template_line_ids.filtered(
                    lambda l: l.task_id.id not in selected_task_ids
                ).unlink()
        return result

    def toggle_active(self):
        """Toggle the active state"""
        for record in self:
            record.active = not record.active

    def create_inspection(self, vehicle_id, scheduled_date=None):
        """Create a new inspection from this template"""
        inspection_obj = self.env['simply.fleet.vehicle.inspection']

        inspection = inspection_obj.create({
            'vehicle_id': vehicle_id,
            'inspection_template_id': self.id,
            'inspection_date': scheduled_date or fields.Datetime.now(),
        })

        inspection.load_template_items()
        return inspection


class VehicleInspectionTemplateLine(models.Model):
    _name = 'simply.fleet.inspection.template.line'
    _description = 'Inspection Form Task Line'
    _order = 'sequence, id'

    template_id = fields.Many2one('simply.fleet.inspection.template',
                                string='Inspection Form', required=True,
                                ondelete='cascade')
    sequence = fields.Integer(string='Sequence', default=10)
    task_id = fields.Many2one('simply.fleet.inspection.task',
                             string='Inspection Task', required=True,
                             ondelete='restrict')

    # Related display fields from task (read-only indicators in the list)
    task_has_pass_fail = fields.Boolean(related='task_id.has_pass_fail', string='Pass/Fail', store=False)
    task_has_info = fields.Boolean(related='task_id.has_info', string='Info', store=False)
    task_has_photo = fields.Boolean(related='task_id.has_photo', string='Photo', store=False)


class VehicleInspectionSchedule(models.Model):
    _name = 'simply.fleet.inspection.schedule'
    _description = 'Vehicle Inspection Schedule'
    _inherit = ['mail.thread', 'mail.activity.mixin']

    name = fields.Char(tracking=True, copy=False)
    active = fields.Boolean(default=True, tracking=True)

    template_id = fields.Many2one(
        'simply.fleet.inspection.template',
        string='Inspection Form',
        required=True,
        tracking=True
    )
    vehicle_ids = fields.Many2many(
        'simply.fleet.vehicle',
        'fleet_vehicle_inspection_schedule_rel',
        'schedule_id',
        'vehicle_id',
        string='Asset',
        tracking=True
    )

    # Recurring or One Time
    schedule_type = fields.Selection([
        ('recurring', 'Recurring'),
        ('one_time', 'One Time'),
    ], required=True, default='recurring', tracking=True)

    # Recurring fields
    interval_number = fields.Integer(string='Repeat Every', default=1, tracking=True)
    interval_type = fields.Selection([
        ('days', 'Days'),
        ('weeks', 'Weeks'),
        ('months', 'Months'),
        ('years', 'Years'),
    ], string='Interval Unit', default='months', tracking=True)
    next_execution_date = fields.Date(string='Next Scheduled Date', tracking=True)
    last_execution_date = fields.Date(string='Last Execution Date', tracking=True)
    # Odometer counterparts to the two fields above — without these, "due
    # odometer" would have to be computed live as "current + interval",
    # which can never actually be exceeded, making km-based overdue/progress
    # detection impossible. These persist the reading from when the
    # schedule last actually ran, exactly like the date fields already do.
    next_execution_odometer = fields.Float(string='Next Scheduled Odometer', tracking=True)
    last_execution_odometer = fields.Float(string='Last Execution Odometer', tracking=True)

    # One Time fields
    scheduled_date = fields.Date(string='Scheduled Date', tracking=True)

    # ── Inspection Interval (Simply Fleet style) ──────────────────────────────
    interval_odometer = fields.Float(
        string='Interval Odometer (Km)',
        help='Inspect every X km'
    )
    interval_duration_number = fields.Integer(
        string='Interval Duration'
    )
    interval_duration_unit = fields.Selection([
        ('days', 'Days'),
        ('weeks', 'Weeks'),
        ('months', 'Months'),
        ('years', 'Years'),
    ], string='Interval Duration Unit', default='days')

    # ── Notification Settings ─────────────────────────────────────────────────
    notify_odometer = fields.Float(
        string='Notify Before (Km)'
    )
    notify_duration_number = fields.Integer(
        string='Notify Before Duration'
    )
    notify_duration_unit = fields.Selection([
        ('days', 'Days'),
        ('weeks', 'Weeks'),
        ('months', 'Months'),
        ('years', 'Years'),
    ], string='Notify Duration Unit', default='days')
    notify_partner_ids = fields.Many2many(
        'res.partner',
        'insp_sched_notify_partner_rel',
        'schedule_id',
        'partner_id',
        string='Notification Recipients'
    )
    notify_email_instructions = fields.Text(
        string='Notification Email Preview',
        help='Any instructions to be added in the notification email (optional)'
    )

    # ── Current odometer display (computed, not stored) ───────────────────────
    current_odometer_display = fields.Char(
        string='Current Odometer Reading',
        compute='_compute_current_odometer_display',
        store=False,
    )

    @api.depends('vehicle_ids')
    def _compute_current_odometer_display(self):
        for record in self:
            if not record.vehicle_ids:
                record.current_odometer_display = False
                continue
            vehicle = record.vehicle_ids[0]
            # On an unsaved record (e.g. while filling in "Add Inspection
            # Schedule"), vehicle.id is a virtual NewId wrapper, not the
            # real database id — searching on it silently matches nothing.
            # _origin.id resolves to the real id in both contexts.
            vehicle_id = vehicle._origin.id or vehicle.id
            # Try the latest fuel log first
            latest_log = self.env['simply.fleet.fuel.log'].search([
                ('vehicle_id', '=', vehicle_id),
                ('odometer', '>', 0),
            ], limit=1, order='date desc, id desc')
            if latest_log and latest_log.odometer:
                odo = int(latest_log.odometer)
                record.current_odometer_display = '%s Km' % '{:,}'.format(odo)
            elif vehicle.initial_odometer:
                odo = int(vehicle.initial_odometer)
                record.current_odometer_display = '%s Km' % '{:,}'.format(odo)
            else:
                record.current_odometer_display = '0 Km'

    # ── Odometer note — explains the baseline the schedule was generated
    # against when there's no completed inspection to anchor it to ────────
    odometer_note = fields.Char(
        string='Odometer Note',
        compute='_compute_odometer_note',
        store=False,
    )

    @api.depends('vehicle_ids', 'template_id')
    def _compute_odometer_note(self):
        for record in self:
            if not record.vehicle_ids or not record.template_id:
                record.odometer_note = False
                continue
            vehicle = record.vehicle_ids[0]
            vehicle_id = vehicle._origin.id or vehicle.id
            prior = self.env['simply.fleet.vehicle.inspection'].search([
                ('vehicle_id', '=', vehicle_id),
                ('inspection_template_id', '=', record.template_id.id),
                ('state', '=', 'completed'),
            ], limit=1)
            if prior:
                record.odometer_note = False
            else:
                record.odometer_note = (
                    "We found no inspection record for this inspection form. As a "
                    "result, the inspection schedule has been generated assuming "
                    "that no previous inspection has been performed for this "
                    "form. If you would like to adjust the mileage or date in "
                    "the schedule, you can do so in the Schedule Preview."
                )

    # ── Schedule Preview — next 5 inspections projected from the current
    # odometer/today's date using the Inspection Interval fields ───────────
    schedule_preview_html = fields.Html(
        string='Schedule Preview',
        compute='_compute_schedule_preview_html',
        sanitize=False,
    )

    @api.depends('vehicle_ids', 'template_id', 'interval_odometer',
                 'interval_duration_number', 'interval_duration_unit')
    def _compute_schedule_preview_html(self):
        for record in self:
            if not record.vehicle_ids or not record.template_id or (
                not record.interval_odometer and not record.interval_duration_number
            ):
                record.schedule_preview_html = False
                continue

            vehicle = record.vehicle_ids[0]
            vehicle_id = vehicle._origin.id or vehicle.id
            latest_log = self.env['simply.fleet.fuel.log'].search([
                ('vehicle_id', '=', vehicle_id),
                ('odometer', '>', 0),
            ], limit=1, order='date desc, id desc')
            base_odo = latest_log.odometer if latest_log and latest_log.odometer \
                else (vehicle.initial_odometer or 0.0)
            base_date = fields.Date.today()
            unit = record.interval_duration_unit or 'days'

            rows = []
            for i in range(1, 6):
                parts = []
                if record.interval_odometer:
                    odo_i = int(base_odo + i * record.interval_odometer)
                    parts.append('%s Km' % '{:,}'.format(odo_i))
                if record.interval_duration_number:
                    date_i = base_date + relativedelta(**{unit: i * record.interval_duration_number})
                    parts.append(date_i.strftime('%b %d, %Y'))
                rows.append(' or '.join(parts))

            record.schedule_preview_html = ''.join(
                '<div class="o_sf_sched_preview_row">%s</div>' % row for row in rows
            )

    # ── List-view display fields (computed, not stored) ──────────────────────
    overdue_days = fields.Integer(
        string='Overdue Days',
        compute='_compute_list_fields',
        store=False,
    )
    status_display = fields.Html(
        string='Status',
        compute='_compute_list_fields',
        store=False,
        sanitize=False,
    )
    due_on_display = fields.Html(
        string='Due On',
        compute='_compute_list_fields',
        store=False,
        sanitize=False,
    )
    last_inspected_display = fields.Html(
        string='Last Inspected',
        compute='_compute_list_fields',
        store=False,
        sanitize=False,
    )

    # Rough day-equivalents used only to size the progress bar — exact
    # calendar math (relativedelta) isn't needed for a visual estimate.
    _INTERVAL_UNIT_DAYS = {'days': 1, 'weeks': 7, 'months': 30, 'years': 365}

    @api.depends(
        'schedule_type', 'next_execution_date', 'scheduled_date',
        'last_execution_date', 'next_execution_odometer', 'last_execution_odometer',
        'vehicle_ids', 'active',
        'interval_odometer', 'interval_duration_number', 'interval_duration_unit',
    )
    def _compute_list_fields(self):
        today = fields.Date.today()
        for record in self:
            vehicle = record.vehicle_ids[:1]
            base_odo = 0.0
            if vehicle:
                vehicle_id = vehicle._origin.id or vehicle.id
                latest_log = self.env['simply.fleet.fuel.log'].search([
                    ('vehicle_id', '=', vehicle_id),
                    ('odometer', '>', 0),
                ], limit=1, order='date desc, id desc')
                base_odo = latest_log.odometer if latest_log and latest_log.odometer \
                    else (vehicle.initial_odometer or 0.0)

            # ── Due On — a real persisted threshold once the schedule has
            # actually run; only projected live from the current reading as
            # a preview before that first run (so it isn't just blank). ──
            due_date = record.next_execution_date if record.schedule_type == 'recurring' \
                else record.scheduled_date
            if not due_date and record.interval_duration_number:
                due_date = today + relativedelta(
                    **{record.interval_duration_unit or 'days': record.interval_duration_number})
            due_odo = record.next_execution_odometer or \
                ((base_odo + record.interval_odometer) if record.interval_odometer else False)

            record.due_on_display = self._sf_two_line_html(due_odo, due_date)

            # ── Last Inspected — only real once it has actually executed ─
            record.last_inspected_display = self._sf_two_line_html(
                record.last_execution_odometer or False, record.last_execution_date)

            # ── Status: overdue/remaining Km and days, whichever set ────
            remaining_km = (due_odo - base_odo) if due_odo else None
            remaining_days = (due_date - today).days if due_date else None

            is_overdue = (remaining_km is not None and remaining_km < 0) or \
                         (remaining_days is not None and remaining_days < 0)

            # Progress bar % — measured against the REAL span between the
            # last run and the next due point once that's known; falls
            # back to the Inspection Interval fields' own estimate only
            # before the schedule has ever executed.
            pct = 0
            if due_odo and remaining_km is not None:
                total_km = (due_odo - record.last_execution_odometer) \
                    if record.last_execution_odometer else record.interval_odometer
                if total_km:
                    pct = max(pct, min(100, round((1 - remaining_km / total_km) * 100)))
            if due_date and remaining_days is not None:
                if record.last_execution_date:
                    total_days = (due_date - record.last_execution_date).days
                elif record.interval_duration_number:
                    total_days = record.interval_duration_number * self._INTERVAL_UNIT_DAYS.get(
                        record.interval_duration_unit or 'days', 1)
                else:
                    total_days = None
                if total_days:
                    pct = max(pct, min(100, round((1 - remaining_days / total_days) * 100)))
            pct = max(0, pct)

            # A schedule that's due but has never actually executed has no
            # real "last run" baseline to measure elapsed progress from, so
            # the math above legitimately comes out to 0% — which then
            # renders as an empty-looking bar with no color at all. Give
            # the "on track" state a small visible sliver instead, purely
            # so the status color always reads at a glance; only overdue
            # rows (pct already clamped to 100 above) are meant to look
            # genuinely full.
            if not is_overdue and (remaining_km is not None or remaining_days is not None) and pct < 8:
                pct = 8

            if is_overdue:
                record.overdue_days = -remaining_days if remaining_days is not None and remaining_days < 0 else 0
                if remaining_km is not None and remaining_km < 0:
                    text = 'Overdue by %s Km' % '{:,.2f}'.format(-remaining_km)
                elif remaining_days is not None and remaining_days < 0:
                    text = 'Overdue by %d days' % -remaining_days
                else:
                    text = 'Overdue'
                color = '#dc3545'
            elif remaining_km is not None or remaining_days is not None:
                record.overdue_days = 0
                parts = []
                if remaining_km is not None:
                    parts.append('%s Km' % '{:,.2f}'.format(remaining_km))
                if remaining_days is not None:
                    parts.append('%d days' % remaining_days)
                text = 'Due in %s' % ' or '.join(parts)
                color = '#28a745'
            else:
                record.overdue_days = 0
                text = '-'
                color = None

            if color:
                record.status_display = (
                    '<div class="o_sf_sched_status_bar_track">'
                    '<div class="o_sf_sched_status_bar_fill" '
                    'style="width:%d%%;background:%s;"></div></div>'
                    '<div class="o_sf_sched_status_text">%s</div>'
                ) % (pct, color, text)
            else:
                record.status_display = '<div class="o_sf_sched_status_text">-</div>'

    @staticmethod
    def _sf_two_line_html(km_value, date_value):
        km_line = '%s Km' % '{:,.0f}'.format(km_value) if km_value else '-'
        date_line = date_value.strftime('%b %d, %Y') if date_value else '-'
        return (
            '<div class="o_sf_sched_two_line_km">%s</div>'
            '<div class="o_sf_sched_two_line_date">%s</div>'
        ) % (km_line, date_line)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get('name'):
                # Auto-generate name: "SCHED-001", "SCHED-002" …
                seq = self.env['ir.sequence'].next_by_code(
                    'simply.fleet.inspection.schedule'
                ) or fields.Date.today().strftime('SCHED-%Y%m%d')
                vals['name'] = seq
        return super().create(vals_list)

    def toggle_active(self):
        """Toggle the active state"""
        for record in self:
            record.active = not record.active

    @api.model
    def _cron_generate_inspections(self):
        """Cron job to generate scheduled inspections"""
        schedules = self.search([('active', '=', True)])
        for schedule in schedules:
            schedule._generate_due_inspections()

    def _generate_due_inspections(self):
        """Generate inspections for vehicles that are due"""
        today = fields.Date.today()

        for vehicle in self.vehicle_ids:
            create_inspection = False

            if self.schedule_type == 'recurring':
                if not self.last_execution_date or \
                   (self.next_execution_date and self.next_execution_date <= today):
                    create_inspection = True

            elif self.schedule_type == 'one_time':
                if self.scheduled_date and self.scheduled_date <= today \
                   and not self.last_execution_date:
                    create_inspection = True

            if create_inspection:
                self.template_id.create_inspection(
                    vehicle.id,
                    fields.Datetime.now()
                )
                latest_log = self.env['simply.fleet.fuel.log'].search([
                    ('vehicle_id', '=', vehicle.id),
                    ('odometer', '>', 0),
                ], limit=1, order='date desc, id desc')
                current_odo = latest_log.odometer if latest_log and latest_log.odometer \
                    else (vehicle.initial_odometer or 0.0)
                self.write({
                    'last_execution_date': today,
                    'last_execution_odometer': current_odo,
                    'next_execution_date': self._calculate_next_date()
                    if self.schedule_type == 'recurring' else False,
                    'next_execution_odometer': (current_odo + self.interval_odometer)
                    if (self.schedule_type == 'recurring' and self.interval_odometer) else False,
                })

    def _calculate_next_date(self):
        """Calculate the next execution date based on interval settings"""
        if not self.interval_number:
            return False
        last_date = self.last_execution_date or fields.Date.today()
        if self.interval_type == 'days':
            return last_date + relativedelta(days=self.interval_number)
        elif self.interval_type == 'weeks':
            return last_date + relativedelta(weeks=self.interval_number)
        elif self.interval_type == 'months':
            return last_date + relativedelta(months=self.interval_number)
        elif self.interval_type == 'years':
            return last_date + relativedelta(years=self.interval_number)
        return False

    def action_schedule_inspections(self):
        """Manually trigger inspection generation for this schedule"""
        self.ensure_one()
        self._generate_due_inspections()
        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('Inspection Generation'),
                'message': _('Inspections have been generated based on the schedule.'),
                'sticky': False,
                'type': 'success',
            }
        }
