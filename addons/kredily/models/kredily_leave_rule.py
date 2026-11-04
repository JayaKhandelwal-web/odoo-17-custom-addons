from odoo import models, fields


class KredilyLeaveRuleType(models.Model):
    _name = 'kredily.leave.rule.type'
    _description = 'Kredily Leave Rule Type'
    _order = 'id asc'

    name = fields.Char(required=True, default='New Leave Type')
    effective_date = fields.Date(string='Effective Date', default=fields.Date.context_today)
    description = fields.Char(default='This is a default description for the Leave Type. You can customise this.')
    short_name = fields.Char(string='Leave Short Name')
    leaves_allowed = fields.Char(string='Leaves Allowed in a Year', default='0.0')
    weekends_count_as_leave = fields.Boolean(default=False)
    holidays_between_leave = fields.Boolean(default=False)
    accrual_basis = fields.Boolean(default=False)
    present_day_basis = fields.Boolean(default=False)
    accrual_frequency = fields.Selection([
        ('Monthly', 'Monthly'), ('Quarterly', 'Quarterly'), ('Yearly', 'Yearly'),
    ], default='Monthly')
    accrual_period = fields.Selection([('End', 'End'), ('Start', 'Start')], default='End')
    allowed_under_probation = fields.Boolean(default=False)
    allowed_under_notice = fields.Boolean(default=False)
    leave_encash_enabled = fields.Boolean(default=False)
    max_leaves_encashable = fields.Char(default='00')
    carry_forward_enabled = fields.Boolean(default=False)
    max_leaves_carry_forward = fields.Char(default='0', help='Days carried into the next leave year when All Remaining Leaves is off.')
    all_remaining_leaves = fields.Boolean(default=False)
    disabled = fields.Boolean(default=False)
    employees = fields.Char(default='No Employees')
    assigned_employee_ids = fields.Many2many(
        'hr.employee', 'kredily_leave_rule_employee_rel', 'rule_id', 'employee_id',
        string='Assigned Employees')

    # Advanced Settings
    max_leaves_allowed_in_month = fields.Char(default='4')
    continuous_leaves_allowed = fields.Char(default='2')
    negative_leaves_allowed = fields.Boolean(default=False)
    negative_leaves_count = fields.Char(default='01')
    future_dated_leaves_allowed = fields.Boolean(default=True)
    future_dated_leaves_allowed_after = fields.Char(default='0')
    backdated_leaves_allowed = fields.Boolean(default=False)
    backdated_leaves_allowed_up_to = fields.Char(default='0')
    apply_leaves_for_next_year_till = fields.Selection([
        ('January', 'January'), ('February', 'February'), ('March', 'March'), ('April', 'April'),
        ('May', 'May'), ('June', 'June'), ('July', 'July'), ('August', 'August'),
        ('September', 'September'), ('October', 'October'), ('November', 'November'), ('December', 'December'),
    ], default='February')

    def _to_dict(self):
        emp_count = len(self.assigned_employee_ids)
        if emp_count == 0:
            employees_label = 'No Employees'
        elif emp_count == 1:
            employees_label = '1 Employee'
        else:
            employees_label = '%d Employees' % emp_count
        return {
            'id': self.id,
            'name': self.name,
            'effectiveDate': self.effective_date.strftime('%m/%d/%y') if self.effective_date else '',
            'description': self.description or '',
            'shortName': self.short_name or '',
            'leavesAllowed': self.leaves_allowed or '0.0',
            'weekendsCountAsLeave': self.weekends_count_as_leave,
            'holidaysBetweenLeave': self.holidays_between_leave,
            'accrualBasis': self.accrual_basis,
            'presentDayBasis': self.present_day_basis,
            'accrualFrequency': self.accrual_frequency,
            'accrualPeriod': self.accrual_period,
            'allowedUnderProbation': self.allowed_under_probation,
            'allowedUnderNotice': self.allowed_under_notice,
            'leaveEncashEnabled': self.leave_encash_enabled,
            'maxLeavesEncashable': self.max_leaves_encashable,
            'carryForwardEnabled': self.carry_forward_enabled,
            'maxLeavesCarryForward': self.max_leaves_carry_forward or '0',
            'allRemainingLeaves': self.all_remaining_leaves,
            'disabled': self.disabled,
            'employees': employees_label,
            'employeeCount': emp_count,
            'assignedEmployeeIds': self.assigned_employee_ids.ids,
            'maxLeavesAllowedInMonth': self.max_leaves_allowed_in_month,
            'continuousLeavesAllowed': self.continuous_leaves_allowed,
            'negativeLeavesAllowed': self.negative_leaves_allowed,
            'negativeLeavesCount': self.negative_leaves_count,
            'futureDatedLeavesAllowed': self.future_dated_leaves_allowed,
            'futureDatedLeavesAllowedAfter': self.future_dated_leaves_allowed_after,
            'backdatedLeavesAllowed': self.backdated_leaves_allowed,
            'backdatedLeavesAllowedUpTo': self.backdated_leaves_allowed_up_to,
            'applyLeavesForNextYearTill': self.apply_leaves_for_next_year_till,
        }
