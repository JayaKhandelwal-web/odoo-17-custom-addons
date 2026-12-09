from odoo import models, fields, api


class KredilyAttendanceGeoLocation(models.Model):
    _name = 'kredily.attendance.geo.location'
    _description = 'Kredily Attendance Geo Location'
    _order = 'id asc'

    name = fields.Char(required=True)
    latitude = fields.Float(digits=(10, 7))
    longitude = fields.Float(digits=(10, 7))


class KredilyAttendanceRule(models.Model):
    _name = 'kredily.attendance.rule'
    _description = 'Kredily Attendance Rule'
    _order = 'id asc'

    name = fields.Char(required=True, default='New Rule')
    description = fields.Char(default='This is a default description for the Attendance. You can customise this.')
    is_default = fields.Boolean(string="Company Default", default=False)
    effective_date = fields.Date(string="Effective Date")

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

    ar_limit_backdated_enabled = fields.Boolean(string="Limit Backdated AR Applications", default=False)
    ar_limit_per_month_enabled = fields.Boolean(string="Limit AR Applications per Month", default=False)

    # Advanced Rules
    clock_device = fields.Selection([
        ('mobile', 'Mobile'), ('web', 'Web'), ('both', 'Both'),
    ], string="Clock In/Out Device", default='mobile')
    overtime_enabled = fields.Boolean(string="Enable Overtime", default=False)
    overtime_approval_enabled = fields.Boolean(string="Overtime Requires Approval", default=False)
    overtime_basis = fields.Selection([
        ('min_work_hours', 'Based on Minimum Work Hours'), ('shift_hours', 'Based on Shift Hours'),
    ], string="Overtime by Minimum Work Duration", default='shift_hours')
    overtime_min_work_hours = fields.Float(string="Minimum Work Hours", default=7.0)
    overtime_before_shift_enabled = fields.Boolean(string="Enable Before Shift", default=False)
    overtime_after_shift_enabled = fields.Boolean(string="Enable After Shift", default=False)
    overtime_break_impact = fields.Selection([
        ('including', 'Including Break'), ('excluding', 'Excluding Break'),
    ], string="Break Impact on Overtime Calculation", default='excluding')
    overtime_round_up_from = fields.Integer(string="Round Up From (In Minutes)", default=31)
    overtime_ignore_up_till = fields.Integer(string="Ignore up Till (In Minutes)", default=15)
    shift_24_hours_enabled = fields.Boolean(string="Enable 24 Hours Shift", default=False)
    web_clock_enabled = fields.Boolean(string="Enable Web Clock", default=False)
    live_gps_tracking_enabled = fields.Boolean(string="Enable Live GPS Tracking (Android)", default=False)
    ip_restriction_enabled = fields.Boolean(string="Enable IP Restriction", default=False)
    allowed_ips = fields.Text(string="Allowed IP Addresses", help="One IP or CIDR range per line (or comma separated).")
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
    comp_off_auto_approve_enabled = fields.Boolean(string="Auto Approve", default=False)
    simple_punches_enabled = fields.Boolean(string="Enable Simple Punches", default=False)
    penalty_rules_enabled = fields.Boolean(string="Enable Penalty Rules", default=False)

    PENALTY_SELECTION = [('half_day', 'Half Day'), ('full_day', 'Full Day')]

    pen_in_time_enabled = fields.Boolean(string="In Time Penalty", default=True)
    pen_in_time_hourly_enabled = fields.Boolean(string="In Time: Enable Hourly Penalty", default=False)
    pen_in_time_allowed = fields.Integer(string="Late Coming Allowed", default=4)
    pen_in_time_interval = fields.Integer(string="In Time: Penalty Interval", default=3)
    pen_in_time_penalty = fields.Selection(PENALTY_SELECTION, string="In Time: Penalty", default='half_day')
    pen_in_time_deduction = fields.Char(string="In Time: Leave Deduction Order", default='casual_leave,earned_leave,loss_of_pay')

    pen_out_time_enabled = fields.Boolean(string="Out Time Penalty", default=True)
    pen_out_time_hourly_enabled = fields.Boolean(string="Out Time: Enable Hourly Penalty", default=False)
    pen_out_time_allowed = fields.Integer(string="Early Leaving Allowed", default=4)
    pen_out_time_interval = fields.Integer(string="Out Time: Penalty Interval", default=3)
    pen_out_time_penalty = fields.Selection(PENALTY_SELECTION, string="Out Time: Penalty", default='half_day')
    pen_out_time_deduction = fields.Char(string="Out Time: Leave Deduction Order", default='casual_leave,earned_leave,loss_of_pay')

    pen_work_duration_enabled = fields.Boolean(string="Work Duration Penalty", default=True)
    pen_work_duration_hourly_enabled = fields.Boolean(string="Work Duration: Enable Hourly Penalty", default=False)
    pen_work_duration_half_day_based_enabled = fields.Boolean(string="Half Day Based on Work Duration", default=False)
    pen_work_duration_allowed = fields.Integer(string="Shortfall in WD Allowed", default=4)
    pen_work_duration_interval = fields.Integer(string="Work Duration: Penalty Interval", default=3)
    pen_work_duration_penalty = fields.Selection(PENALTY_SELECTION, string="Work Duration: Penalty", default='half_day')
    pen_work_duration_deduction = fields.Char(string="Work Duration: Leave Deduction Order", default='casual_leave,earned_leave,loss_of_pay')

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
            'effective_date': self.effective_date.isoformat() if self.effective_date else '',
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
            'ar_limit_backdated_enabled': self.ar_limit_backdated_enabled,
            'ar_limit_per_month_enabled': self.ar_limit_per_month_enabled,
            'clock_device': self.clock_device,
            'overtime_enabled': self.overtime_enabled,
            'overtime_approval_enabled': self.overtime_approval_enabled,
            'overtime_basis': self.overtime_basis,
            'overtime_min_work_hours': self.overtime_min_work_hours,
            'overtime_before_shift_enabled': self.overtime_before_shift_enabled,
            'overtime_after_shift_enabled': self.overtime_after_shift_enabled,
            'overtime_break_impact': self.overtime_break_impact,
            'overtime_round_up_from': self.overtime_round_up_from,
            'overtime_ignore_up_till': self.overtime_ignore_up_till,
            'shift_24_hours_enabled': self.shift_24_hours_enabled,
            'web_clock_enabled': self.web_clock_enabled,
            'live_gps_tracking_enabled': self.live_gps_tracking_enabled,
            'ip_restriction_enabled': self.ip_restriction_enabled,
            'allowed_ips': self.allowed_ips or '',
            'kredeye_enabled': self.kredeye_enabled,
            'auto_clock_in_out_enabled': self.auto_clock_in_out_enabled,
            'selfie_attendance_enabled': self.selfie_attendance_enabled,
            'geo_fencing_enabled': self.geo_fencing_enabled,
            'geo_location_id': self.geo_location_id.id if self.geo_location_id else None,
            'attendance_radius': self.attendance_radius,
            'map_type': self.map_type,
            'comp_off_enabled': self.comp_off_enabled,
            'comp_off_auto_approve_enabled': self.comp_off_auto_approve_enabled,
            'simple_punches_enabled': self.simple_punches_enabled,
            'penalty_rules_enabled': self.penalty_rules_enabled,
            'pen_in_time_enabled': self.pen_in_time_enabled,
            'pen_in_time_hourly_enabled': self.pen_in_time_hourly_enabled,
            'pen_in_time_allowed': self.pen_in_time_allowed,
            'pen_in_time_interval': self.pen_in_time_interval,
            'pen_in_time_penalty': self.pen_in_time_penalty,
            'pen_in_time_deduction': self.pen_in_time_deduction or '',
            'pen_out_time_enabled': self.pen_out_time_enabled,
            'pen_out_time_hourly_enabled': self.pen_out_time_hourly_enabled,
            'pen_out_time_allowed': self.pen_out_time_allowed,
            'pen_out_time_interval': self.pen_out_time_interval,
            'pen_out_time_penalty': self.pen_out_time_penalty,
            'pen_out_time_deduction': self.pen_out_time_deduction or '',
            'pen_work_duration_enabled': self.pen_work_duration_enabled,
            'pen_work_duration_hourly_enabled': self.pen_work_duration_hourly_enabled,
            'pen_work_duration_half_day_based_enabled': self.pen_work_duration_half_day_based_enabled,
            'pen_work_duration_allowed': self.pen_work_duration_allowed,
            'pen_work_duration_interval': self.pen_work_duration_interval,
            'pen_work_duration_penalty': self.pen_work_duration_penalty,
            'pen_work_duration_deduction': self.pen_work_duration_deduction or '',
        }
