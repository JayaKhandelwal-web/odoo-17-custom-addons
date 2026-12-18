from odoo import models, fields, api, _
from odoo.exceptions import ValidationError


class HrEmployee(models.Model):
    _inherit = 'hr.employee'

    kredily_invite_count = fields.Integer(string="Invite Count", default=0)
    kredily_blood_group = fields.Selection([
        ('a+', 'A+'), ('a-', 'A-'), ('b+', 'B+'), ('b-', 'B-'),
        ('ab+', 'AB+'), ('ab-', 'AB-'), ('o+', 'O+'), ('o-', 'O-'),
    ], string="Blood Group")
    kredily_disabled = fields.Boolean(string="Is Employee Disabled", default=False)
    kredily_card_template = fields.Char(string="Stationery Card Template")
    kredily_card_color = fields.Char(string="Stationery Card Brand Color")
    kredily_is_ceo = fields.Boolean(string="Is CEO", default=False)
    kredily_is_admin = fields.Boolean(string="Is CEO / HR Admin", default=False)
    kredily_is_finance_admin = fields.Boolean(string="Is Finance Admin", default=False)
    kredily_is_hr_executive = fields.Boolean(string="Is HR Executive", default=False)
    kredily_grade_id = fields.Many2one('kredily.employee.grade', string="Grade")

    # Current Address
    kredily_curr_address_line1 = fields.Char(string="Current Address Line 1")
    kredily_curr_address_line2 = fields.Char(string="Current Address Line 2")
    kredily_curr_country = fields.Char(string="Current Address Country")
    kredily_curr_state = fields.Char(string="Current Address State")
    kredily_curr_city = fields.Char(string="Current Address City")
    kredily_curr_pincode = fields.Char(string="Current Address Pincode")
    kredily_house_type = fields.Selection([
        ('owned', 'Owned'), ('rented', 'Rented'),
    ], string="House Type")
    kredily_staying_since = fields.Date(string="Staying Since")
    kredily_living_since = fields.Date(string="Living in Current City Since")

    # Permanent Address
    kredily_perm_address_line1 = fields.Char(string="Permanent Address Line 1")
    kredily_perm_address_line2 = fields.Char(string="Permanent Address Line 2")
    kredily_perm_country = fields.Char(string="Permanent Address Country")
    kredily_perm_state = fields.Char(string="Permanent Address State")
    kredily_perm_city = fields.Char(string="Permanent Address City")
    kredily_perm_pincode = fields.Char(string="Permanent Address Pincode")
    kredily_same_as_current = fields.Boolean(string="Permanent address same as current")

    # Work Tab - Basic Info
    kredily_employee_code = fields.Char(string="Employee ID")
    kredily_date_of_joining = fields.Date(string="Date of Joining")
    kredily_probation_period = fields.Char(string="Probation Period")
    kredily_employee_type = fields.Selection([
        ('full_time', 'Full Time'), ('part_time', 'Part Time'),
        ('contract', 'Contract'), ('intern', 'Intern'),
    ], string="Employee Type")
    kredily_probation_status = fields.Selection([
        ('confirmed', 'Confirmed'), ('pending', 'Pending'),
    ], string="Probation Status")
    kredily_work_experience_years = fields.Integer(string="Work Experience (Years)")
    kredily_work_experience_months = fields.Integer(string="Work Experience (Months)")
    kredily_billing_status = fields.Selection([
        ('billable', 'Billable'), ('non_billable', 'Non-Billable'),
    ], string="Billing Status", default='non_billable')
    kredily_contract_valid_upto = fields.Date(string="Contract Valid Upto")

    # Work Tab - Work Info
    kredily_job_title = fields.Char(string="Job Title")
    kredily_sub_department = fields.Char(string="Sub Department")

    # Work Tab - Resignation Info
    kredily_resignation_status = fields.Selection([
        ('none', 'None'), ('pending', 'Pending'), ('approved', 'Approved'), ('rejected', 'Rejected'),
    ], string="Resignation Status", default='none')
    kredily_notice_period = fields.Char(string="Notice Period")
    kredily_resignation_date = fields.Date(string="Resignation Date")
    kredily_last_working_day = fields.Date(string="Last Working Day")

    # Individual PF & ESI Settings
    kredily_pf_applicable = fields.Boolean(string="PF Applicable", default=True)
    kredily_pf_number = fields.Char(string="PF Number")
    kredily_pf_date_joined = fields.Date(string="PF Date Joined")
    kredily_uan = fields.Char(string="UAN")
    kredily_aadhaar_number = fields.Char(string="Aadhaar Number")
    kredily_eps_number = fields.Char(string="EPS Number")
    kredily_vpf = fields.Float(string="VPF", default=0.0)
    kredily_pf_eff_date = fields.Date(string="PF Effective Date")
    kredily_pf_override = fields.Boolean(string="PF Override", default=False)
    kredily_pf_employee_note = fields.Char(string="PF Employee")
    kredily_pf_employer_note = fields.Char(string="PF Employer")
    kredily_exclude_pf_from_ctc = fields.Boolean(string="Exclude PF from CTC", default=False)
    kredily_statutory_minimum = fields.Boolean(string="Statutory Minimum", default=False)
    kredily_edli_admin_charges = fields.Boolean(string="EDLI & Admin Charges", default=False)
    kredily_esi_applicable = fields.Boolean(string="ESI Applicable", default=True)
    kredily_esi_number = fields.Char(string="ESI Number")
    kredily_esi_eff_date = fields.Date(string="ESI Effective Date")
    kredily_esi_override = fields.Boolean(string="ESI Override", default=False)
    kredily_esi_employee_note = fields.Char(string="ESI Employee", default='.0075 * Gross')
    kredily_esi_employer_note = fields.Char(string="ESI Employer", default='.0325 * Gross')

    # Directory - Verify tab
    kredily_pan_number = fields.Char(string="PAN Number")
    kredily_alternate_phone = fields.Char(string="Alternate Phone Number")
    kredily_email_verified = fields.Boolean(string="Official Email Verified", default=False)
    kredily_phone_verified = fields.Boolean(string="Phone Number Verified", default=False)
    kredily_dob_verified = fields.Boolean(string="Date of Birth Verified", default=False)
    kredily_pan_verified = fields.Boolean(string="PAN Number Verified", default=False)
    kredily_permanent_address_verified = fields.Boolean(string="Permanent Address Verified", default=False)
    kredily_current_address_verified = fields.Boolean(string="Current Address Verified", default=False)
    kredily_personal_email_verified = fields.Boolean(string="Personal Email Verified", default=False)
    kredily_alternate_phone_verified = fields.Boolean(string="Alternate Phone Number Verified", default=False)
    kredily_gender_verified = fields.Boolean(string="Gender Verified", default=False)
    kredily_blood_group_verified = fields.Boolean(string="Blood Group Verified", default=False)
    kredily_marital_status_verified = fields.Boolean(string="Marital Status Verified", default=False)
    kredily_education_verified = fields.Boolean(string="Education Verified", default=False)
    kredily_family_details_verified = fields.Boolean(string="Family Details Verified", default=False)
    kredily_emergency_contact_verified = fields.Boolean(string="Emergency Contact Verified", default=False)

    # Attendance Rules
    kredily_attendance_rule_id = fields.Many2one('kredily.attendance.rule', string="Attendance Rule")
    kredily_attendance_rule_effective_date = fields.Date(string="Attendance Rule Effective Date")

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        to_assign = records.filtered(lambda r: not r.kredily_employee_code)
        if to_assign:
            # Compute the starting number once and increment it in memory for
            # each record, rather than re-searching per record - a mid-loop
            # search isn't guaranteed to see the previous iteration's write
            # yet, which let back-to-back creates land on the same number.
            # New employees start inactive (pending approval) here, so the
            # default active-only search would miss them entirely and hand
            # out the same number to every employee still awaiting approval -
            # include inactive records explicitly to avoid that collision.
            existing = self.with_context(active_test=False).search(
                [('kredily_employee_code', '!=', False)])
            nums = [int(c) for c in existing.mapped('kredily_employee_code') if c.isdigit()]
            next_code = (max(nums) if nums else 0) + 1
            for rec in to_assign:
                rec.kredily_employee_code = str(next_code)
                next_code += 1
            # A plain search() elsewhere (including a later, separate call to
            # this same create()) isn't guaranteed to see these codes unless
            # they're flushed - without this, two employees created back to
            # back can each compute the same "next" number.
            to_assign.flush_recordset(['kredily_employee_code'])
        return records

    @api.constrains('work_email', 'private_email', 'work_phone', 'mobile_phone')
    def _check_kredily_unique_contact_details(self):
        # Last-line-of-defense uniqueness check that applies no matter how the
        # record is written - the UI-level duplicate checks in the controller
        # give a nicer, earlier error, but this constraint is what makes the
        # rule actually universal (backend form, import, RPC, everything).
        # Checked against inactive employees too (active_test=False), since
        # hr_employee_approval creates new hires inactive until approved and
        # a duplicate must still be caught during that pending window.
        Employee = self.env['hr.employee'].sudo().with_context(active_test=False)
        for emp in self:
            emails = {(emp.work_email or '').strip().lower(), (emp.private_email or '').strip().lower()}
            emails.discard('')
            for email in emails:
                dupe = Employee.search([
                    ('id', '!=', emp.id),
                    '|', ('work_email', '=ilike', email), ('private_email', '=ilike', email),
                ], limit=1)
                if dupe:
                    raise ValidationError(_(
                        '"%(value)s" is already used as an email address by %(name)s. '
                        'Each employee must have a unique email address.'
                    ) % {'value': email, 'name': dupe.name})
            phones = {(emp.work_phone or '').strip(), (emp.mobile_phone or '').strip()}
            phones.discard('')
            for phone in phones:
                dupe = Employee.search([
                    ('id', '!=', emp.id),
                    '|', ('work_phone', '=', phone), ('mobile_phone', '=', phone),
                ], limit=1)
                if dupe:
                    raise ValidationError(_(
                        '"%(value)s" is already used as a phone number by %(name)s. '
                        'Each employee must have a unique phone number.'
                    ) % {'value': phone, 'name': dupe.name})

    @api.model
    def kredily_find_duplicate_name(self, first_name, last_name):
        """Return the existing employee whose FIRST and LAST name match (case-insensitive,
        extra spaces ignored, middle names ignored), or False.

        Used by the Onboard Employee form so the same first + last name can't be added twice.
        Inactive employees count too: hr_employee_approval creates new hires inactive until
        they are approved, and those must still block a duplicate.
        """
        def norm(s):
            return ' '.join((s or '').split()).casefold()

        first, last = norm(first_name), norm(last_name)
        if not first or not last:
            return False
        Employee = self.env['hr.employee'].sudo().with_context(active_test=False)
        candidates = Employee.search([('name', 'ilike', first_name.strip()), ('name', 'ilike', last_name.strip())])
        for emp in candidates:
            tokens = norm(emp.name).split(' ')
            if len(tokens) >= 2 and tokens[0] == first and tokens[-1] == last:
                return {'id': emp.id, 'name': emp.name, 'code': emp.kredily_employee_code or ''}
        return False

    @api.constrains('name')
    def _check_kredily_unique_full_name(self):
        """No two employees may share the same first AND last name - however the record is created
        or renamed (backend form, import, RPC, other modules). Case and extra spaces are ignored;
        middle names are ignored; inactive/pending employees count.

        Bypass (only for flows that legitimately copy a person, e.g. branch transfer):
        with_context(allow_duplicate_employee_name=True). Module install/data loading is skipped.
        """
        ctx = self.env.context
        if ctx.get('allow_duplicate_employee_name') or ctx.get('install_mode') or ctx.get('module'):
            return
        Employee = self.env['hr.employee'].sudo().with_context(active_test=False)
        for emp in self:
            tokens = ' '.join((emp.name or '').split()).casefold().split(' ')
            if len(tokens) < 2:
                continue  # a single word has no first/last pair to compare
            first, last = tokens[0], tokens[-1]
            others = Employee.search([('id', '!=', emp.id), ('name', 'ilike', first), ('name', 'ilike', last)])
            for other in others:
                ot = ' '.join((other.name or '').split()).casefold().split(' ')
                if len(ot) >= 2 and ot[0] == first and ot[-1] == last:
                    raise ValidationError(_(
                        'An employee named "%(other)s" already exists. '
                        'Two employees cannot have the same first name and last name.'
                    ) % {'other': other.name})

    def unlink(self):
        deleted_codes = sorted({
            int(c) for c in self.mapped('kredily_employee_code') if c and c.isdigit()
        })
        result = super().unlink()
        if deleted_codes:
            # Shift down by one, per deleted code below it, only the codes
            # that came after what was deleted - not a full 1..N recompute,
            # which on real data with pre-existing gaps/duplicates would
            # reassign numbers to employees that were never actually
            # affected. Inactive employees (e.g. pending approval) are
            # included so the sequence stays consistent with the one
            # create() assigns from.
            remaining = self.sudo().with_context(active_test=False).search(
                [('kredily_employee_code', '!=', False)])
            remaining = remaining.filtered(lambda e: e.kredily_employee_code.isdigit())
            for emp in remaining:
                code = int(emp.kredily_employee_code)
                shift = sum(1 for dc in deleted_codes if dc < code)
                if shift:
                    emp.kredily_employee_code = str(code - shift)
            remaining.flush_recordset(['kredily_employee_code'])
        return result
