from odoo import models, fields, api


class KredilyAttendanceGeoLocation(models.Model):
    _name = 'kredily.attendance.geo.location'
    _description = 'Kredily Attendance Geo Location'
    _order = 'id asc'

    name = fields.Char(required=True)


class KredilyAttendanceRule(models.Model):
    _name = 'kredily.attendance.rule'
    _description = 'Kredily Attendance Rule'
    _order = 'id asc'

    name = fields.Char(required=True, default='New Rule')
    description = fields.Char(default='This is a default description for the Attendance. You can customise this.')
    is_default = fields.Boolean(string="Company Default", default=False)

    # General Rules - Shift Timings
    in_time = fields.Char(string="In Time", default='10:30 AM')
    out_time = fields.Char(string="Out Time", default='07:30 PM')

    auto_deduction = fields.Boolean(string="Enable Auto Deduction", default=False)
    manual_deduction_date = fields.Integer(string="Manual Deduction Date", default=31)

    # General Rules - Anomaly Settings
    anomaly_tracking = fields.Boolean(string="Enable Anomaly Tracking", default=True)
    in_time_enabled = fields.Boolean(string="In Time Anomaly", default=True)
    in_time_grace = fields.Char(string="In Time Grace Period", default='00:10')
    out_time_enabled = fields.Boolean(string="Out Time Anomaly", default=True)
    out_time_grace = fields.Char(string="Out Time Grace Period", default='00:30')
    work_duration_enabled = fields.Boolean(string="Work Duration Anomaly", default=True)
    full_day_hours = fields.Char(string="Full Day Hours", default='07:00')
    half_day_hours = fields.Char(string="Half Day Hours", default='04:00')
    max_break_duration_enabled = fields.Boolean(string="Maximum Total Break Duration", default=False)
    max_break_duration = fields.Char(string="Maximum Total Break Duration Value", default='03:00')
    max_breaks_enabled = fields.Boolean(string="Maximum No. of Breaks", default=False)
    max_breaks_count = fields.Integer(string="Maximum No. of Breaks Value", default=2)
    auto_clock_out_enabled = fields.Boolean(string="Auto Clock-out", default=True)

    # Advanced Rules
    clock_device = fields.Selection([
        ('mobile', 'Mobile'), ('web', 'Web'), ('both', 'Both'),
    ], string="Clock In/Out Device", default='mobile')
    overtime_enabled = fields.Boolean(string="Enable Overtime", default=False)
    overtime_approval_enabled = fields.Boolean(string="Overtime Requires Approval", default=False)
    shift_24_hours_enabled = fields.Boolean(string="Enable 24 Hours Shift", default=False)
    ip_restriction_enabled = fields.Boolean(string="Enable IP Restriction", default=False)
    kredeye_enabled = fields.Boolean(string="Enable KredEYE", default=False)
    auto_clock_in_out_enabled = fields.Boolean(string="Enable Auto Clock IN/OUT Rule", default=False)
    selfie_attendance_enabled = fields.Boolean(string="Enable Attendance with Selfie", default=False)
    geo_fencing_enabled = fields.Boolean(string="Enable Geo Fencing", default=False)
    geo_location_id = fields.Many2one('kredily.attendance.geo.location', string="Geo Location")
    attendance_radius = fields.Integer(string="Maximum Attendance Radius (m)", default=50)
    map_type = fields.Selection([
        ('roadmap', 'Roadmap'), ('satellite', 'Satellite'),
    ], string="Map Type", default='roadmap')
    comp_off_enabled = fields.Boolean(string="Enable Comp Off", default=False)
    simple_punches_enabled = fields.Boolean(string="Enable Simple Punches", default=False)

    employee_ids = fields.One2many('hr.employee', 'kredily_attendance_rule_id', string="Assigned Employees")
    employee_count = fields.Integer(compute='_compute_employee_count')

    @api.depends('employee_ids')
    def _compute_employee_count(self):
        for rec in self:
            rec.employee_count = len(rec.employee_ids)

    def _to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'description': self.description or '',
            'is_default': self.is_default,
            'employee_count': self.employee_count,
            'in_time': self.in_time or '',
            'out_time': self.out_time or '',
            'auto_deduction': self.auto_deduction,
            'manual_deduction_date': self.manual_deduction_date,
            'anomaly_tracking': self.anomaly_tracking,
            'in_time_enabled': self.in_time_enabled,
            'in_time_grace': self.in_time_grace or '',
            'out_time_enabled': self.out_time_enabled,
            'out_time_grace': self.out_time_grace or '',
            'work_duration_enabled': self.work_duration_enabled,
            'full_day_hours': self.full_day_hours or '',
            'half_day_hours': self.half_day_hours or '',
            'max_break_duration_enabled': self.max_break_duration_enabled,
            'max_break_duration': self.max_break_duration or '',
            'max_breaks_enabled': self.max_breaks_enabled,
            'max_breaks_count': self.max_breaks_count,
            'auto_clock_out_enabled': self.auto_clock_out_enabled,
            'clock_device': self.clock_device,
            'overtime_enabled': self.overtime_enabled,
            'overtime_approval_enabled': self.overtime_approval_enabled,
            'shift_24_hours_enabled': self.shift_24_hours_enabled,
            'ip_restriction_enabled': self.ip_restriction_enabled,
            'kredeye_enabled': self.kredeye_enabled,
            'auto_clock_in_out_enabled': self.auto_clock_in_out_enabled,
            'selfie_attendance_enabled': self.selfie_attendance_enabled,
            'geo_fencing_enabled': self.geo_fencing_enabled,
            'geo_location_id': self.geo_location_id.id if self.geo_location_id else None,
            'attendance_radius': self.attendance_radius,
            'map_type': self.map_type,
            'comp_off_enabled': self.comp_off_enabled,
            'simple_punches_enabled': self.simple_punches_enabled,
        }
