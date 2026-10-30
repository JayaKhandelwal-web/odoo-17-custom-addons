from odoo import models, fields, api
import calendar

from .kredily_salary_formula import standard_breakup, esi_wage_eligible

_COLORS = [
    '#4f46e5', '#16a34a', '#dc2626', '#2563eb', '#0891b2',
    '#7c3aed', '#d97706', '#059669', '#db2777', '#ea580c',
]


def _initials(name):
    parts = (name or '').split()
    return ''.join(p[0].upper() for p in parts[:2]) if parts else '??'


# Maps a structure rule's name (lowercased) to the kredily.pay.register field
# it feeds. Rules not in this map that are plain earnings (BASIC/ALW,
# not an employer contribution) are folded into 'special_allowance' instead
# of being dropped, so the earning columns still add up to Gross.
_STRUCT_FIELD_MAP = {
    'basic': 'basic',
    'hra': 'hra',
    'hotel allowance': 'hotel_allowance',
    'medical allowance': 'medical_allowance',
    'petrol': 'petrol',
    'petrol allowance 1': 'petrol_allowance_1',
    'special allowance': 'special_allowance',
    'special allowances': 'special_allowance',
    'pf employer': 'pf_employer',
    'pf employee': 'pf_employee',
    'esi employer': 'esi_employer',
    'esi employee': 'esi_employee',
    'professional tax': 'pt',
    'pt': 'pt',
    'income tax': 'income_tax',
    'tds': 'income_tax',
}
# Deduction-side fields carry rule amounts using this codebase's negative
# convention (e.g. 'result = -round(...)'); these columns store the
# magnitude, so they need abs() when pulled from a computed rule.
_STRUCT_DEDUCTION_FIELDS = {'pf_employee', 'esi_employee', 'pt', 'income_tax'}


class KredilyPayRegister(models.Model):
    _name = 'kredily.pay.register'
    _description = 'Kredily Pay Register Entry'
    _order = 'payroll_status asc, id asc'
    _sql_constraints = [
        ('payroll_employee_uniq', 'unique(payroll_id, employee_id)',
         'An employee already has a pay register entry for this payroll period.'),
    ]

    entry_id = fields.Char(string='ID', readonly=True)
    payroll_id = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id = fields.Many2one('hr.employee', ondelete='set null')
    employee_name = fields.Char(string='Employee Name', required=True)
    avatar_initials = fields.Char(string='Initials', default='?')
    avatar_color = fields.Char(string='Avatar Color', default='#4f46e5')
    change_type = fields.Selection([
        ('new', 'New'),
        ('salary_struct_change', 'CTC Changed'),
        ('lop_change', 'LOP Change'),
        ('bank_change', 'Bank Change'),
        ('missing_pan', 'Missing PAN'),
        ('incomplete_profile', 'Incomplete Profile'),
    ], string='Change Type', default='new')
    change_count = fields.Integer(string='Change Count', default=1)
    location = fields.Char(string='Location')
    pt_location = fields.Char(string='PT Location')
    department = fields.Char(string='Department')
    designation = fields.Char(string='Designation')
    pan_number = fields.Char(string='PAN')
    pf_number = fields.Char(string='PF Number')
    esic_number = fields.Char(string='ESIC Number')
    uan_number = fields.Char(string='UAN Number')
    bank_name = fields.Char(string='Bank Name')
    ifsc_code = fields.Char(string='IFSC Code')
    bank_account = fields.Char(string='Bank Account')
    payment_mode = fields.Char(string='Payment Mode', default='Bank Transfer')
    working_days = fields.Char(string='Working Days', default='30/30')
    payout_status = fields.Char(string='Payout Status', default='Pay')
    gross = fields.Float(string='Gross', default=0.0)
    pay_status = fields.Char(string='Pay Status')
    basic = fields.Float(string='Basic', default=0.0)
    hra = fields.Float(string='HRA', default=0.0)
    overtime = fields.Float(string='Overtime', default=0.0)
    hotel_allowance = fields.Float(string='Hotel Allowance', default=0.0)
    medical_allowance = fields.Float(string='Medical Allowance', default=0.0)
    petrol = fields.Float(string='PETROL', default=0.0)
    petrol_allowance_1 = fields.Float(string='Petrol Allowance 1', default=0.0)
    special_allowance = fields.Float(string='Special Allowance', default=0.0)
    income_tax = fields.Float(string='Income Tax', default=0.0)
    pf_employer = fields.Float(string='PF Employer', default=0.0)
    pf_employee = fields.Float(string='PF Employee', default=0.0)
    esi_employee = fields.Float(string='ESI Employee', default=0.0)
    esi_employer = fields.Float(string='ESI Employer', default=0.0)
    pt = fields.Float(string='PT', default=0.0)
    lop = fields.Float(string='LOP', default=0.0)
    net_pay = fields.Float(string='Net Pay', default=0.0)
    payout_pay_status = fields.Selection([
        ('paid', 'Paid'), ('initiated', 'Initiated'), ('failed', 'Failed'),
        ('unpaid', 'Unpaid'), ('pending', 'Pending'),
        ('uncertain', 'Uncertain'), ('approval_pending', 'Approval Pending'),
    ], default='unpaid', string='Payout Payment Status')
    payout_transaction_ref = fields.Char(string='Transaction Details')
    payout_status_reason = fields.Text(string='Status Update Reason')
    bank_branch_name = fields.Char(string='Branch Name')
    utr_no = fields.Char(string='UTR No.')
    payout_date = fields.Date(string='Payout Date')
    payroll_status = fields.Selection([
        ('pending', 'Pending'),
        ('completed', 'Completed'),
    ], string='Payroll Status', default='pending')
    has_payment_icon = fields.Boolean(string='Has Payment', default=False)

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if not rec.entry_id:
                rec.entry_id = f"AT{rec.employee_id.id}" if rec.employee_id else f"AT{rec.id}"
        return records

    def _compute_change_badge(self, pan_number, pf_number, esic_number, uan_number):
        """Live completeness check, shown as the "Changes" badge in Pay
        Register. PAN missing is called out on its own (it blocks statutory
        filing); other missing identifiers are lumped into a generic
        "Incomplete Profile" badge. Falls back to the stored change_type
        (e.g. salary/LOP/bank changes recorded elsewhere) when the profile
        is complete."""
        missing = [v for v in (pan_number, self.bank_account, self.ifsc_code,
                                self.department, self.designation,
                                pf_number, esic_number, uan_number) if not v]
        if not pan_number:
            return 'missing_pan', 'Missing PAN', len(missing)
        if missing:
            return 'incomplete_profile', 'Incomplete Profile', len(missing)
        change_label = dict(self._fields['change_type'].selection).get(self.change_type, '')
        return self.change_type, change_label, self.change_count

    def _to_dict(self):
        status_label = dict(self._fields['payroll_status'].selection).get(self.payroll_status, '')
        pan_number = self.employee_id.kredily_pan_number if self.employee_id else self.pan_number
        pf_number = self.employee_id.kredily_pf_number if self.employee_id else self.pf_number
        esic_number = self.employee_id.kredily_esi_number if self.employee_id else self.esic_number
        uan_number = self.employee_id.kredily_uan if self.employee_id else self.uan_number
        change_type, change_label, change_count = self._compute_change_badge(
            pan_number, pf_number, esic_number, uan_number)
        return {
            'id': self.id,
            'entry_id': self.entry_id,
            'emp_code': self.employee_id.kredily_employee_code if self.employee_id else '',
            'emp_id': self.employee_id.id if self.employee_id else None,
            'employee_name': self.employee_name,
            'avatar_initials': self.avatar_initials or _initials(self.employee_name),
            'avatar_color': self.avatar_color or '#4f46e5',
            'change_type': change_type,
            'change_label': change_label,
            'change_count': change_count,
            'location': self.location or '',
            'pt_location': self.pt_location or '',
            'department': self.department or '',
            'designation': self.designation or '',
            'pan_number': pan_number or '',
            'pf_number': pf_number or '',
            'esic_number': esic_number or '',
            'uan_number': uan_number or '',
            'bank_name': self.bank_name or '',
            'ifsc_code': self.ifsc_code or '',
            'bank_account': self.bank_account or '',
            'payment_mode': self.payment_mode or 'Bank Transfer',
            'working_days': self.working_days or '30/30',
            'payout_status': self.payout_status or 'Pay',
            'gross': int(self.gross),
            'pay_status': self.pay_status or '',
            'basic': int(self.basic),
            'hra': int(self.hra),
            'overtime': int(self.overtime),
            'hotel_allowance': int(self.hotel_allowance),
            'medical_allowance': int(self.medical_allowance),
            'petrol': int(self.petrol),
            'petrol_allowance_1': int(self.petrol_allowance_1),
            'special_allowance': int(self.special_allowance),
            'income_tax': int(self.income_tax),
            'pf_employer': int(self.pf_employer),
            'pf_employee': int(self.pf_employee),
            'esi_employee': int(self.esi_employee),
            'esi_employer': int(self.esi_employer),
            'pt': int(self.pt),
            'lop': self.lop,
            'net_pay': int(self.net_pay),
            'payroll_status': self.payroll_status,
            'status_label': status_label,
            'has_payment_icon': self.has_payment_icon,
        }

    @api.model
    def get_list(self, payroll_id, page=1, per_page=100, search='', status_filter='', department=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1, 'net_pay_total': 0}
        self._seed_data(payroll)
        self._compute_payroll(payroll_id)
        domain = [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]
        if search:
            domain += ['|', '|', '|', ('employee_name', 'ilike', search), ('entry_id', 'ilike', search),
                       ('department', 'ilike', search),
                       ('employee_id.kredily_employee_code', 'ilike', search)]
        if status_filter:
            domain += [('payroll_status', '=', status_filter)]
        if department:
            domain += [('department', '=', department)]
        total = self.search_count(domain)
        offset = (page - 1) * per_page
        records = self.search(domain, offset=offset, limit=per_page)
        pages = max(1, -(-total // per_page))
        net_total = sum(r.net_pay for r in self.search(domain))
        return {
            'rows': [r._to_dict() for r in records],
            'total': total,
            'page': page,
            'pages': pages,
            'net_pay_total': int(net_total),
            'departments': sorted({d for d in self.search(
                [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]).mapped('department') if d}),
        }

    @api.model
    def import_lop(self, payroll_id, rows):
        """LOP Import: set each employee's LOP days for this cycle from an uploaded sheet
        (rows: {id, employee, lop}) and recalculate. Matched by ID (AT..) or name.
        Already-processed (completed) rows are locked and reported as skipped."""
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'updated': 0, 'skipped': []}
        self._seed_data(payroll)
        Att = self.env['kredily.attendance.entry']
        Att._seed_data(payroll)
        records = self.search([('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)])
        by_key = {}
        for r in records:
            by_key[(r.entry_id or '').strip().lower()] = r
            by_key[(r.employee_name or '').strip().lower()] = r
        updated_emp_ids, skipped = [], []
        for row in rows or []:
            key = str(row.get('id') or '').strip().lower()
            name = str(row.get('employee') or '').strip().lower()
            rec = by_key.get(key) or by_key.get(name)
            label = row.get('id') or row.get('employee') or '?'
            if not rec or not rec.employee_id:
                skipped.append('%s (no such employee)' % label)
                continue
            if rec.payroll_status == 'completed':
                skipped.append('%s (payroll already run)' % label)
                continue
            try:
                days = int(round(float(str(row.get('lop') or 0).replace(',', '').strip() or 0)))
            except ValueError:
                skipped.append('%s (invalid LOP)' % label)
                continue
            if days < 0:
                skipped.append('%s (invalid LOP)' % label)
                continue
            entry = Att.search([('payroll_id', '=', payroll_id),
                                ('employee_id', '=', rec.employee_id.id)], limit=1)
            if entry:
                entry.write({'total_lop': days})
            else:
                Att.create({'payroll_id': payroll_id, 'employee_id': rec.employee_id.id,
                            'employee_name': rec.employee_name, 'total_lop': days})
            updated_emp_ids.append(rec.employee_id.id)
        if updated_emp_ids:
            self._compute_payroll(payroll_id, employee_ids=updated_emp_ids)
        return {'updated': len(updated_emp_ids), 'skipped': skipped}

    def _to_payout_dict(self):
        status_labels = {
            'paid': 'Paid', 'initiated': 'Initiated', 'failed': 'Failed',
            'unpaid': 'Unpaid', 'pending': 'Pending',
            'uncertain': 'Uncertain', 'approval_pending': 'Approval Pending',
        }
        return {
            'id': self.id,
            'entry_id': self.entry_id,
            'emp_code': self.employee_id.kredily_employee_code if self.employee_id else '',
            'emp_id': self.employee_id.id if self.employee_id else None,
            'employee_name': self.employee_name,
            'avatar_initials': self.avatar_initials or _initials(self.employee_name),
            'avatar_color': self.avatar_color or '#4f46e5',
            'department': self.department or '',
            'designation': self.designation or '',
            'location': self.location or '',
            'payment_mode': self.payment_mode or '',
            'bank_name': self.bank_name or '',
            'bank_branch_name': self.bank_branch_name or '',
            'ifsc_code': self.ifsc_code or '',
            'bank_account': self.bank_account or '',
            'utr_no': self.utr_no or '',
            'payout_date': self.payout_date.strftime('%d-%b-%Y') if self.payout_date else '',
            'net_pay': int(self.net_pay),
            'payout_pay_status': self.payout_pay_status or 'unpaid',
            'status_label': status_labels.get(self.payout_pay_status, 'Unpaid'),
            'payout_transaction_ref': self.payout_transaction_ref or '',
            'payout_status_reason': self.payout_status_reason or '',
        }

    @api.model
    def get_payout_list(self, payroll_id, page=1, per_page=20, search=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1,
                    'counts': {}, 'net_pay_total': 0}
        self._seed_data(payroll)
        domain = [('payroll_id', '=', payroll_id), ('payroll_status', '=', 'completed'),
                  ('employee_id.active', '=', True)]
        if search:
            domain += ['|', ('employee_name', 'ilike', search), ('entry_id', 'ilike', search)]
        total = self.search_count(domain)
        lim = per_page if per_page > 0 else total or 1
        offset = (page - 1) * lim
        records = self.search(domain, offset=offset, limit=lim)
        pages = max(1, -(-total // lim))
        all_recs = self.search(domain)
        from collections import Counter
        sc = Counter(r.payout_pay_status for r in all_recs)
        return {
            'rows': [r._to_payout_dict() for r in records],
            'total': total,
            'page': page,
            'pages': pages,
            'net_pay_total': int(sum(r.net_pay for r in all_recs)),
            'counts': {
                'paid': sc.get('paid', 0),
                'initiated': sc.get('initiated', 0),
                'failed': sc.get('failed', 0),
                'unpaid': sc.get('unpaid', 0),
                'pending': sc.get('pending', 0),
                'uncertain': sc.get('uncertain', 0),
                'approval_pending': sc.get('approval_pending', 0),
            },
        }

    @api.model
    def get_jv_output(self, payroll_id):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total_debit': 0, 'total_credit': 0}
        self._seed_data(payroll)
        records = self.search([('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)])
        count = len(records)

        def total(fname):
            return sum(getattr(r, fname) for r in records)

        debit_heads = [
            ('HRA', 'hra'),
            ('Basic', 'basic'),
            ('Overtime', 'overtime'),
            ('PF Employer', 'pf_employer'),
            ('ESI Employer', 'esi_employer'),
            ('Special Allowances', 'special_allowance'),
            ('PETROL', 'petrol'),
            ('Hotel Allowance', 'hotel_allowance'),
            ('Medical Allowance', 'medical_allowance'),
            ('Petrol Allowance 1', 'petrol_allowance_1'),
        ]
        credit_heads = [
            ('PF Employee', 'pf_employee'),
            ('ESI Employee', 'esi_employee'),
            ('PT', 'pt'),
            ('Income Tax', 'income_tax'),
        ]
        rows = []
        total_debit = 0
        total_credit = 0
        for label, fname in debit_heads:
            amount = int(total(fname))
            total_debit += amount
            rows.append({'description': label, 'no_of_employees': count, 'debit': amount, 'credit': 0})
        for label, fname in credit_heads:
            amount = int(total(fname))
            total_credit += amount
            rows.append({'description': label, 'no_of_employees': count, 'debit': 0, 'credit': amount})
        net_pay_total = int(sum(r.net_pay for r in records))
        total_credit += net_pay_total
        rows.append({'description': 'NetPay Amount', 'no_of_employees': count, 'debit': 0, 'credit': net_pay_total})
        return {
            'rows': rows,
            'total_debit': total_debit,
            'total_credit': total_credit,
        }

    @api.model
    def update_lop(self, record_id, lop):
        record = self.browse(record_id)
        if record.exists():
            record.write({'lop': lop})
            self._compute_payroll(record.payroll_id.id, employee_ids=[record.employee_id.id])
            return record._to_dict()
        return False

    def _compute_payroll(self, payroll_id, employee_ids=None, record_ids=None):
        """Recompute gross/lop/overtime/PF/ESI/net_pay for pending rows of this
        payroll from Attendance LOP, Overtime, Adhoc earnings/deductions, Tax
        Overrides and Salary Hold. Completed rows are left untouched (locked
        history) so Run Payroll acts as a real finalize/lock step."""
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists() or not payroll.period_start:
            return
        ps = payroll.period_start
        days_in_month = calendar.monthrange(ps.year, ps.month)[1]

        settings = self.env['kredily.payroll.settings'].get_settings()

        domain = [('payroll_id', '=', payroll_id), ('payroll_status', '=', 'pending')]
        if employee_ids:
            domain.append(('employee_id', 'in', employee_ids))
        if record_ids:
            domain.append(('id', 'in', record_ids))
        rows = self.search(domain)
        if not rows:
            return
        emp_ids = rows.mapped('employee_id').ids

        # A revision row is auto-seeded for every employee at old_ctc == new_ctc
        # (see kredily.salary.revision._seed_data) and never refreshed after
        # that, so an untouched row must not be treated as a deliberate
        # override - otherwise it permanently shadows the live contract wage
        # even after the employee's CTC is edited elsewhere. Only a row whose
        # new_ctc was actually changed away from old_ctc counts as a revision.
        revisions = self.env['kredily.salary.revision'].search([
            ('payroll_id', '=', payroll_id), ('employee_id', 'in', emp_ids)])
        revision_by_emp = {r.employee_id.id: r.new_ctc for r in revisions
                            if r.employee_id and r.new_ctc and r.new_ctc != r.old_ctc}

        attendance = self.env['kredily.attendance.entry'].search([
            ('payroll_id', '=', payroll_id), ('employee_id', 'in', emp_ids)])
        lop_days_by_emp = {a.employee_id.id: a.total_lop for a in attendance if a.employee_id}

        overtime = self.env['kredily.overtime.entry'].search([
            ('payroll_id', '=', payroll_id), ('employee_id', 'in', emp_ids)])
        overtime_by_emp = {o.employee_id.id: o.overtime_pay for o in overtime if o.employee_id}

        adhoc = self.env['kredily.adhoc'].search([('payroll_id', '=', payroll_id)])
        adhoc_earn_by_name = {}
        adhoc_deduct_by_name = {}
        for a in adhoc:
            target = adhoc_earn_by_name if a.component_type == 'earning' else adhoc_deduct_by_name
            target[a.employee_name] = target.get(a.employee_name, 0.0) + a.amount

        overrides = self.env['kredily.tax.override'].search([
            ('payroll_id', '=', payroll_id), ('employee_id', 'in', emp_ids),
            ('tab', 'in', ('pt', 'income_tax'))])
        override_by_emp_tab = {(o.employee_id.id, o.tab): o.amount for o in overrides if o.employee_id}

        holds = self.env['kredily.salary.hold'].search([
            ('payroll_id', '=', payroll_id), ('employee_id', 'in', emp_ids)])
        hold_by_emp = {h.employee_id.id: h.pay_action for h in holds if h.employee_id}

        contracts = self.env['hr.contract'].search(
            [('employee_id', 'in', emp_ids), ('state', 'not in', ['cancel'])],
            order='date_start desc')
        contract_by_emp = {}
        for c in contracts:
            contract_by_emp.setdefault(c.employee_id.id, c)

        for row in rows:
            emp = row.employee_id
            contract = contract_by_emp.get(emp.id) if emp else False
            ctc_known = True
            if emp and emp.id in revision_by_emp:
                gross = revision_by_emp[emp.id]
            elif contract and contract.wage:
                # Live contract wage, not the row's stale seeded value - a row
                # can predate the employee getting a contract/wage assigned,
                # or the wage can change after the row was first created.
                gross = float(contract.wage)
            else:
                # No revision / contract wage: row.gross is all we have. It is
                # kept as the CTC input and never overwritten below, otherwise
                # each recompute would apply the formula to its own output.
                gross = row.gross
                ctc_known = False
            is_on_hold = bool(emp and hold_by_emp.get(emp.id) == 'on_hold')

            lop_days = lop_days_by_emp.get(emp.id, 0) if emp else 0
            per_day = (gross / days_in_month) if days_in_month else 0.0
            lop_amount = per_day * lop_days

            overtime_pay = overtime_by_emp.get(emp.id, 0.0) if emp else 0.0
            adhoc_earn = adhoc_earn_by_name.get(row.employee_name, 0.0)
            adhoc_deduct = adhoc_deduct_by_name.get(row.employee_name, 0.0)

            # The company salary formula (kredily_salary_formula.standard_breakup)
            # decides Basic / HRA / PF / ESI / Special Allowance / Gross / Net
            # for everyone, whatever structure they are on. The assigned
            # structure is still evaluated for what the formula does not
            # cover: Professional Tax, Income Tax and any custom deduction.
            struct_amounts = {}
            extra_deduction = 0.0
            structure = contract.struct_id if contract else False
            if structure:
                for rule_res in structure.kredily_compute_rules(gross, employee=emp):
                    rule_name_lower = (rule_res['name'] or '').strip().lower()
                    if rule_name_lower == 'overtime':
                        continue
                    field = _STRUCT_FIELD_MAP.get(rule_name_lower)
                    amt = rule_res['amount']
                    if field:
                        struct_amounts[field] = struct_amounts.get(field, 0.0) + amt
                    elif rule_res['category_code'] in ('BASIC', 'ALW') and not rule_res['is_employer_contribution']:
                        continue  # extra earnings are absorbed by Special Allowance
                    else:
                        extra_deduction += amt

            # PF/ESI applicability: company-level has_pf/has_esi setting, plus
            # (only when individual overrides are allowed) each employee's own
            # "PF Override" / "ESI Override" toggle (Directory > Verify >
            # Individual PF & ESI Settings). ESI also needs CTC <= the ESI
            # wage limit.
            allow_override = settings.get('allow_individual_pf_esi_override', True)
            pf_has = settings.get('has_pf', True)
            if allow_override and emp and (not emp.kredily_pf_applicable or emp.kredily_pf_override):
                pf_has = False
            esi_has = bool(settings.get('has_esi', True) and esi_wage_eligible(gross))
            if allow_override and emp and (not emp.kredily_esi_applicable or emp.kredily_esi_override):
                esi_has = False

            parts = standard_breakup(gross, pf_applicable=pf_has, esi_applicable=esi_has)
            basic = round(parts['basic'], 2)
            hra = 0.0
            hotel_allowance = medical_allowance = petrol = petrol_allowance_1 = 0.0
            pf_employer = round(parts['pf_employer'], 2)
            pf_employee = round(parts['pf_employee'], 2)
            esi_employer = round(parts['esi_employer'], 2)
            esi_employee = round(parts['esi_employee'], 2)
            special_allowance = round(gross - (basic + pf_employer + esi_employer), 2)
            formula_gross = round(basic + special_allowance + esi_employer + esi_employee, 2)
            net_pay_baseline = round(formula_gross - (pf_employee + esi_employee), 2)

            pt = 0.0
            if emp and settings.get('has_pt', False):
                if (emp.id, 'pt') in override_by_emp_tab:
                    pt = override_by_emp_tab[(emp.id, 'pt')]
                elif 'pt' in struct_amounts:
                    pt = round(abs(struct_amounts['pt']), 2)

            if emp and (emp.id, 'income_tax') in override_by_emp_tab:
                income_tax = override_by_emp_tab[(emp.id, 'income_tax')]
            elif 'income_tax' in struct_amounts:
                income_tax = round(abs(struct_amounts['income_tax']), 2)
            else:
                income_tax = 0.0

            net_pay = (net_pay_baseline - lop_amount + overtime_pay + adhoc_earn - adhoc_deduct
                       - pt - income_tax + extra_deduction)

            # On Hold freezes payment (no LOP/overtime applied, Net Pay is 0
            # since nothing is being paid out this cycle) but the salary
            # breakdown itself - Basic/HRA/Special Allowance/PF/ESI - stays
            # the normally-computed reference value, since it reflects the
            # employee's CTC/structure, not whether they're being paid.
            row.write({
                'gross': formula_gross if ctc_known else row.gross,
                'basic': basic,
                'hra': hra,
                'hotel_allowance': hotel_allowance,
                'medical_allowance': medical_allowance,
                'petrol': petrol,
                'petrol_allowance_1': petrol_allowance_1,
                'special_allowance': special_allowance,
                'lop': 0.0 if is_on_hold else lop_amount,
                'overtime': 0.0 if is_on_hold else overtime_pay,
                'pf_employee': pf_employee,
                'pf_employer': pf_employer,
                'esi_employee': esi_employee,
                'esi_employer': esi_employer,
                'pt': pt,
                'income_tax': income_tax,
                'net_pay': 0.0 if is_on_hold else net_pay,
                'pay_status': 'On Hold' if is_on_hold else '',
            })

    @api.model
    def update_payout_status(self, record_id, new_status, transaction_ref='', reason=''):
        record = self.browse(record_id)
        if record.exists():
            vals = {
                'payout_pay_status': new_status,
                'payout_transaction_ref': transaction_ref,
                'payout_status_reason': reason,
            }
            if new_status == 'paid' and not record.payout_date:
                vals['payout_date'] = fields.Date.today()
            record.write(vals)
            return record._to_payout_dict()
        return False

    def _number_to_words_indian(self, num):
        ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
                'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen',
                'Eighteen', 'Nineteen']
        tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

        def three_digits(n):
            s = ''
            if n >= 100:
                s += ones[n // 100] + ' Hundred'
                n %= 100
                if n:
                    s += ' And '
            if n >= 20:
                s += tens[n // 10]
                if n % 10:
                    s += '-' + ones[n % 10]
            elif n > 0:
                s += ones[n]
            return s

        def integer_to_words(n):
            if n == 0:
                return 'Zero'
            parts = []
            crore, n = divmod(n, 10000000)
            lakh, n = divmod(n, 100000)
            thousand, n = divmod(n, 1000)
            hundred = n
            if crore:
                parts.append(three_digits(crore) + ' Crore')
            if lakh:
                parts.append(three_digits(lakh) + ' Lakh')
            if thousand:
                parts.append(three_digits(thousand) + ' Thousand')
            if hundred:
                parts.append(three_digits(hundred))
            return ', '.join(parts)

        val = abs(num or 0)
        formatted = '{:.1f}'.format(val)
        int_str, dec_str = formatted.split('.')
        int_part = int(int_str)
        dec_digit = int(dec_str)
        words = integer_to_words(int_part)
        if dec_digit > 0:
            words += ' Point ' + (ones[dec_digit] or 'Zero')
        return words + ' Only'

    def _payslip_pdf(self):
        import io
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import mm
        from reportlab.lib import colors
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib.enums import TA_CENTER
        from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer

        payroll = self.payroll_id
        month_name = payroll.period_start.strftime('%B') if payroll and payroll.period_start else ''
        year = payroll.period_start.year if payroll and payroll.period_start else ''
        company = self.env.company

        def fmt(v):
            n = int(round(v or 0))
            sign = '-' if n < 0 else ''
            s = str(abs(n))
            if len(s) > 3:
                last3, rest = s[-3:], s[:-3]
                groups = []
                while len(rest) > 2:
                    groups.insert(0, rest[-2:])
                    rest = rest[:-2]
                if rest:
                    groups.insert(0, rest)
                s = ','.join(groups) + ',' + last3
            return sign + s

        earnings = [
            ('Basic', self.basic), ('HRA', self.hra), ('Overtime', self.overtime),
            ('PETROL', self.petrol), ('Hotel Allowance', self.hotel_allowance),
            ('Medical Allowance', self.medical_allowance),
            ('Petrol Allowance 1', self.petrol_allowance_1),
            ('Special Allowances', self.special_allowance),
        ]
        earnings = [(l, v) for l, v in earnings if v]
        total_earnings = sum(v for _, v in earnings)

        deductions = [
            ('PF Employee', self.pf_employee), ('ESI Employee', self.esi_employee),
            ('PT', self.pt), ('Income Tax', self.income_tax),
        ]
        deductions = [(l, v) for l, v in deductions if v]
        total_deductions = sum(v for _, v in deductions)

        styles = getSampleStyleSheet()
        title_style = ParagraphStyle('title', parent=styles['Heading1'], alignment=TA_CENTER, fontSize=15)
        addr_style = ParagraphStyle('addr', parent=styles['Normal'], alignment=TA_CENTER, fontSize=8, textColor=colors.HexColor('#555555'))
        month_style = ParagraphStyle('month', parent=styles['Heading2'], alignment=TA_CENTER, fontSize=11)
        note_style = ParagraphStyle('note', parent=styles['Normal'], alignment=TA_CENTER, fontSize=8, textColor=colors.HexColor('#888888'))

        buf = io.BytesIO()
        doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=18 * mm, bottomMargin=18 * mm,
                                 leftMargin=16 * mm, rightMargin=16 * mm)
        elements = []
        if company.logo:
            import base64
            from reportlab.platypus import Image
            logo_buf = io.BytesIO(base64.b64decode(company.logo))
            logo_img = Image(logo_buf, width=20 * mm, height=20 * mm)
            logo_img.hAlign = 'CENTER'
            elements.append(logo_img)
            elements.append(Spacer(1, 4))
        elements.append(Paragraph(company.name or 'Company', title_style))
        addr_bits = [company.street, company.city, company.state_id.name if company.state_id else '', company.zip]
        addr = ', '.join(b for b in addr_bits if b)
        if addr:
            elements.append(Paragraph(addr, addr_style))
        elements.append(Spacer(1, 8))
        elements.append(Paragraph(f'Payslip for the Month of {month_name}, {year}', month_style))
        elements.append(Spacer(1, 10))

        emp_code = self.employee_id.kredily_employee_code if self.employee_id else ''
        emp_rows = [
            ['Name:', self.employee_name or '', 'Employee ID:', emp_code or ''],
            ['Designation:', self.designation or '', 'Bank Name:', self.bank_name or ''],
            ['Department:', self.department or '', 'Bank Account No.:', self.bank_account or ''],
            ['Location:', self.location or '', 'PAN No.:', self.pan_number or ''],
            ['Effective Work Days:', self.working_days or '', '', ''],
            ['LOP:', str(self.lop or 0), '', ''],
        ]
        emp_table = Table(emp_rows, colWidths=[38 * mm, 52 * mm, 38 * mm, 52 * mm])
        emp_table.setStyle(TableStyle([
            ('FONTSIZE', (0, 0), (-1, -1), 9),
            ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
            ('FONTNAME', (2, 0), (2, -1), 'Helvetica-Bold'),
            ('TEXTCOLOR', (0, 0), (-1, -1), colors.HexColor('#333333')),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
            ('TOPPADDING', (0, 0), (-1, -1), 5),
        ]))
        elements.append(emp_table)
        elements.append(Spacer(1, 12))

        def ed_table(title, rows, total_label, total_val):
            data = [[title, 'Amount']] + [[l, fmt(v)] for l, v in rows] + [[total_label, fmt(total_val)]]
            t = Table(data, colWidths=[55 * mm, 30 * mm])
            t.setStyle(TableStyle([
                ('FONTSIZE', (0, 0), (-1, -1), 9),
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#f4f5f7')),
                ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
                ('FONTNAME', (0, -1), (-1, -1), 'Helvetica-Bold'),
                ('LINEABOVE', (0, -1), (-1, -1), 0.75, colors.HexColor('#333333')),
                ('ALIGN', (1, 0), (1, -1), 'RIGHT'),
                ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#dde2ea')),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
                ('TOPPADDING', (0, 0), (-1, -1), 4),
            ]))
            return t

        ed_wrap = Table([[
            ed_table('Earnings', earnings, 'Total Earnings (Rs)', total_earnings),
            ed_table('Deductions', deductions, 'Total Deductions (Rs)', total_deductions),
        ]], colWidths=[87 * mm, 87 * mm])
        ed_wrap.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP')]))
        elements.append(ed_wrap)
        elements.append(Spacer(1, 14))

        net_table = Table([['Net Pay For The Month:', fmt(self.net_pay)]], colWidths=[100 * mm, 74 * mm])
        net_table.setStyle(TableStyle([
            ('FONTSIZE', (0, 0), (-1, -1), 11),
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica-Bold'),
            ('ALIGN', (1, 0), (1, 0), 'RIGHT'),
            ('TEXTCOLOR', (0, 0), (-1, -1), colors.HexColor('#1c1c1c')),
        ]))
        elements.append(net_table)
        elements.append(Spacer(1, 6))
        elements.append(Paragraph(f'(Rupees {self._number_to_words_indian(self.net_pay)})', styles['Normal']))
        elements.append(Spacer(1, 16))
        elements.append(Paragraph('This is a system generated payslip and does not require signature.', note_style))

        doc.build(elements)
        return buf.getvalue()

    @api.model
    def run_payroll(self, payroll_id, record_ids=None):
        self._compute_payroll(payroll_id, record_ids=record_ids)
        domain = [('payroll_id', '=', payroll_id), ('payroll_status', '=', 'pending'),
                  ('employee_id.active', '=', True)]
        if record_ids:
            domain.append(('id', 'in', record_ids))
        self.search(domain).write({'payroll_status': 'completed'})
        return True

    @api.model
    def revert_payroll(self, payroll_id):
        self.search([('payroll_id', '=', payroll_id), ('payroll_status', '=', 'completed'),
                     ('employee_id.active', '=', True)]).write(
            {'payroll_status': 'pending'})
        return True

    def _seed_data(self, payroll):
        existing_emp_ids = self.search([('payroll_id', '=', payroll.id)]).mapped('employee_id').ids
        employees = self.env['hr.employee'].search([('id', 'not in', existing_emp_ids)], order='id asc')
        for emp in employees:
            wage = 0
            try:
                contract = self.env['hr.contract'].search([
                    ('employee_id', '=', emp.id),
                    ('state', 'in', ['open', 'pending', 'draft']),
                ], limit=1, order='date_start desc')
                wage = int(contract.wage) if contract else 0
            except Exception:
                pass
            location = ''
            pt_location = ''
            department = ''
            designation = ''
            bank_name = ''
            ifsc_code = ''
            bank_account = ''
            if emp.work_location_id:
                location = emp.work_location_id.name or ''
            if emp.address_id and emp.address_id.state_id:
                pt_location = emp.address_id.state_id.name or ''
            if emp.department_id:
                department = emp.department_id.name or ''
            if emp.job_id:
                designation = emp.job_id.name or ''
            try:
                if emp.bank_account_ids:
                    bank = emp.bank_account_ids[0]
                    bank_account = bank.acc_number or ''
                    if bank.bank_id:
                        bank_name = bank.bank_id.name or ''
                        ifsc_code = bank.bank_id.bic or ''
            except Exception:
                pass
            seed_settings = self.env['kredily.payroll.settings'].get_settings()
            seed_pf = bool(seed_settings.get('has_pf', True))
            seed_esi = bool(seed_settings.get('has_esi', True) and esi_wage_eligible(wage))
            if seed_settings.get('allow_individual_pf_esi_override', True):
                seed_pf = seed_pf and bool(emp.kredily_pf_applicable and not emp.kredily_pf_override)
                seed_esi = seed_esi and bool(emp.kredily_esi_applicable and not emp.kredily_esi_override)
            parts = standard_breakup(wage, pf_applicable=seed_pf, esi_applicable=seed_esi)
            basic = round(parts['basic'], 2)
            pf_employee = round(parts['pf_employee'], 2)
            pf_employer = round(parts['pf_employer'], 2)
            esi_employee = round(parts['esi_employee'], 2)
            esi_employer = round(parts['esi_employer'], 2)
            special_allowance = round(wage - (basic + pf_employer + esi_employer), 2) if wage else 0
            gross = round(basic + special_allowance + esi_employer + esi_employee, 2) if wage else 0
            seed_net = round(gross - (pf_employee + esi_employee), 2) if wage else 0
            try:
                with self.env.cr.savepoint():
                    self.create({
                        'payroll_id': payroll.id,
                        'employee_id': emp.id,
                        'entry_id': f'AT{emp.id}',
                        'employee_name': emp.name or '',
                        'avatar_initials': _initials(emp.name),
                        'avatar_color': _COLORS[emp.id % len(_COLORS)],
                        'change_type': 'new',
                        'change_count': 1,
                        'location': location,
                        'pt_location': pt_location,
                        'department': department,
                        'designation': designation,
                        'pan_number': emp.kredily_pan_number or '',
                        'pf_number': emp.kredily_pf_number or '',
                        'esic_number': emp.kredily_esi_number or '',
                        'uan_number': emp.kredily_uan or '',
                        'bank_name': bank_name,
                        'ifsc_code': ifsc_code,
                        'bank_account': bank_account,
                        'payment_mode': 'Bank Transfer' if bank_account else '',
                        'working_days': '30/30',
                        'payout_status': 'Pay',
                        'gross': gross,
                        'pay_status': '',
                        'basic': basic,
                        'hra': 0.0,
                        'overtime': 0.0,
                        'hotel_allowance': 0.0,
                        'medical_allowance': 0.0,
                        'petrol': 0.0,
                        'petrol_allowance_1': 0.0,
                        'special_allowance': special_allowance,
                        'income_tax': 0.0,
                        'pf_employer': pf_employer,
                        'pf_employee': pf_employee,
                        'esi_employee': esi_employee,
                        'esi_employer': esi_employer,
                        'pt': 0.0,
                        'lop': 0.0,
                        'net_pay': seed_net,
                        'payroll_status': 'pending',
                        'has_payment_icon': False,
                    })
            except Exception:
                continue
