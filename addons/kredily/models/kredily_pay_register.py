from odoo import models, fields, api, _
from odoo.exceptions import UserError
import calendar
import json
from datetime import date
import io

from .kredily_salary_formula import (
    payslip_theme, compute_income_tax, standard_breakup, esi_wage_eligible, pf_ceiling_applies, breakup_kwargs, pay_base_days, cycle_dates,
    effective_on,
    PF_ADMIN_PCT, EDLI_PCT,
)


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
    'dearness allowance': 'da',
    'da': 'da',
}
JOINS_NEXT_CYCLE = 'Joins next cycle'
NO_SALARY = 'No salary assigned'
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
    da = fields.Float(string='DA', default=0.0)
    comp_ontop = fields.Float(string='Components (outside CTC)', default=0.0)
    comp_in_ctc = fields.Float(string='Components (inside CTC)', default=0.0)
    comp_deduction = fields.Float(string='Component Deductions', default=0.0)
    comp_taxable = fields.Float(string='Taxable Component Pay', default=0.0)
    comp_breakup = fields.Text(string='Component Breakup (JSON)')
    overtime = fields.Float(string='Overtime', default=0.0)
    leave_encashment = fields.Float(string='Leave Encashment', default=0.0)
    penalty_lop_days = fields.Float(string='Penalty LOP Days', default=0.0)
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
    loan_emi = fields.Float(string='Loan EMI', default=0.0)
    reimbursement_amt = fields.Float(string='Reimbursement (payroll)', default=0.0)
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

    def _components(self):
        """Recurring components paid on this row (list of dicts)."""
        self.ensure_one()
        try:
            return json.loads(self.comp_breakup or '[]')
        except ValueError:
            return []

    @api.model
    def _fy_label(self, period_start):
        y = period_start.year if period_start.month >= 4 else period_start.year - 1
        return '%d-%d' % (y, y + 1)

    @api.model
    def _holidays_in_cycle(self, period_start, settings):
        cs, ce = cycle_dates(period_start, settings.get('pay_cycle_from') or 1)
        hols = self.env['kredily.holiday'].sudo().search([('date', '>=', cs), ('date', '<=', ce)])
        return len({h.date for h in hols if h.date.weekday() != 6})

    @api.model
    def _evaluate_components(self, candidates, emp, settings, period_start, lop_days, base_days):
        """Turn the structure's extra earning rules into paid components using
        each component's own settings (Component tab):

        - Annual Limit: monthly amount is capped at limit / 12 (numeric limits only)
        - LOP Dependant: scaled by the employee's paid-day ratio
        - Proof Required (or Mandatory Proof Submission for reimbursements):
          paid only once the employee's tax declaration for the FY is approved.
          Unproven amounts inside CTC fall back to Special Allowance (taxable
          pay); outside CTC they are not paid
        - Included in CTC: Yes carves the amount out of Special Allowance,
          No pays it on top of CTC
        - Taxable / ESI Applicable are carried on each line (tax computation,
          ESI wage)"""
        if not candidates:
            return []
        Rule = self.env['kredily.salary.rule']
        approved = bool(emp) and bool(self.env['kredily.declaration'].sudo().search_count([
            ('employee_id', '=', emp.id), ('financial_year', '=', self._fy_label(period_start)),
            ('status', '=', 'approved')]))
        lines = []
        for c in candidates:
            rule = Rule.browse(c['rule_id'])
            if not rule.exists() or not rule.active:
                continue
            amt = max(c['amount'], 0.0)
            if amt <= 0:
                continue
            kind = rule.kredily_type or 'allowance'
            if kind == 'contribution':
                continue
            try:
                limit = float(rule.annual_limit or 0)
            except ValueError:
                limit = 0.0
            capped = bool(limit > 0 and amt * 12 > limit)
            if capped:
                amt = limit / 12.0
            if rule.lop_dependant and base_days:
                amt *= max(base_days - lop_days, 0) / float(base_days)
            need_proof = bool(rule.proof_required or (
                settings.get('mandatory_proof_submission') and kind == 'reimbursement'))
            pending = need_proof and not approved
            lines.append({
                'rule_id': rule.id, 'name': rule.name, 'amount': round(amt, 2), 'kind': kind,
                'taxable': bool(rule.taxable), 'esi': bool(rule.esi_applicable),
                'in_ctc': bool(rule.included_in_ctc), 'capped': capped,
                'proof_required': need_proof, 'proof_pending': pending,
            })
        return lines

    @api.model
    def tax_summary(self, employee, fy_start_year):
        """Annual tax picture for one employee and financial year, used by
        My Pay > Tax Computation and Form 16:

        - salary = gross of every pay register row in the FY
        - exempt = non-taxable components, plus one-time adhoc payments when
          "One-time payment taxable" is off
        - regime / deductions come from the employee's tax declaration (old
          regime: standard deduction 50,000, 80C up to 1.5L, 80D up to 25,000
          and the declared HRA exemption; the HRA exemption counts once the
          declaration is submitted, or only once HR approves it when "Don't
          consider HRA by default" is on)"""
        settings = self.env['kredily.payroll.settings'].get_settings()
        start, end = date(fy_start_year, 4, 1), date(fy_start_year + 1, 3, 31)
        rows = self.search([('employee_id', '=', employee.id),
                            ('payroll_id.period_start', '>=', start), ('payroll_id.period_start', '<=', end)])
        gross = sum(round(r.gross or 0) for r in rows)
        one_time = 0.0
        if rows:
            adhoc = self.env['kredily.adhoc'].search([
                ('payroll_id', 'in', rows.mapped('payroll_id').ids),
                ('employee_name', '=', employee.name), ('component_type', '=', 'earning'),
                ('frequency', '=', 'one_time')])
            one_time = sum(adhoc.mapped('amount'))
        exempt = sum(round((r.comp_in_ctc + r.comp_ontop - r.comp_taxable) or 0) for r in rows)
        if not settings.get('one_time_payment_taxable'):
            exempt += round(one_time)
        decl = self.env['kredily.declaration'].sudo().search([
            ('employee_id', '=', employee.id),
            ('financial_year', '=', '%d-%d' % (fy_start_year, fy_start_year + 1))], limit=1)
        regime = decl.regime if decl and decl.status in ('submitted', 'approved') else 'new'
        items = {}
        if decl and decl.items:
            try:
                items = json.loads(decl.items)
            except ValueError:
                items = {}
        pt = sum(round(r.pt or 0) for r in rows)
        out = {'gross': gross, 'exempt': exempt, 'one_time': round(one_time), 'regime': regime, 'pt': pt,
               'tax_paid': sum(round(r.income_tax or 0) for r in rows), 'std_deduction': 75000,
               'hra_exemption': 0, 'c80': 0, 'd80': 0, 'nps': 0}
        if regime == 'old':
            out['std_deduction'] = 50000
            out['c80'] = min(float(items.get('sec_80c') or 0), 150000)
            out['d80'] = min(float(items.get('sec_80d') or 0), 25000)
            out['nps'] = min(float(items.get('nps') or 0), 50000)  # 80CCD(1B), old regime only
            hra_ok = decl.status == 'approved' if settings.get('dont_consider_hra_default') else True
            out['hra_exemption'] = float(items.get('hra') or 0) if hra_ok else 0
        taxable = max(gross - exempt - out['hra_exemption'] - pt - out['std_deduction']
                      - out['c80'] - out['d80'] - out['nps'], 0)
        out['taxable'] = taxable
        out.update(compute_income_tax(taxable, regime))
        return out

    @api.model
    def _slab_pt(self, emp, settings, period_start, earned_gross):
        """(PT amount, state) for one month from the state slabs, honouring
        the employee's PT toggle/state override and the company's state list."""
        if not emp.kredily_pt_applicable:
            return 0.0, ''
        state = emp._kredily_pt_state(settings)
        if not state:
            return 0.0, ''
        if not settings.get('pt_all_states', True):
            allowed = {x.lower() for x in settings.get('pt_states') or []}
            if state.lower() not in allowed:
                return 0.0, ''
        amount = self.env['kredily.pt.slab'].monthly_pt(
            state, earned_gross, month=period_start.month, gender=emp.gender)
        return amount, state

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
            'entry_id': self.employee_id._payroll_id(self.entry_id),
            'emp_code': self.employee_id._payroll_id(),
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
            'da': int(self.da),
            'components': self._components(),
            'comp_total': int(self.comp_in_ctc + self.comp_ontop),
            'overtime': int(self.overtime),
            'hotel_allowance': int(self.hotel_allowance),
            'medical_allowance': int(self.medical_allowance),
            'petrol': int(self.petrol),
            'petrol_allowance_1': int(self.petrol_allowance_1),
            'special_allowance': int(self.special_allowance),
            'income_tax': int(self.income_tax),
            'pf_employer': int(self.pf_employer),
            'loan_emi': int(self.loan_emi or 0),
            'pf_employee': int(self.pf_employee),
            'esi_employee': int(self.esi_employee),
            'esi_employer': int(self.esi_employer),
            'pt': int(self.pt),
            'lop': self.lop,
            'lop_days': self._lop_days(),
            'net_pay': int(self.net_pay),
            'payroll_status': self.payroll_status,
            'status_label': status_label,
            'has_payment_icon': self.has_payment_icon,
        }

    @api.model
    def _by_employee_order(self, domain):
        """Rows in employee order, so the on-screen IDs read 1, 2, 3 ... Ordering a many2one
        in SQL sorts by the employee's name, so sort by the employee's id here."""
        return self.search(domain).sorted(key=lambda r: (r.employee_id.id or 0, r.id))

    @api.model
    def changed_row_ids(self, payroll_id):
        """Calculated rows whose employee or contract was edited after the row was last
        calculated. Kredily flags these as "changes in Employee Data" until recalculated."""
        rows = self.search([('payroll_id', '=', payroll_id), ('employee_id.active', '=', True),
                            ('payroll_status', '=', 'completed')])
        changed = []
        for row in rows:
            emp = row.employee_id
            contract = self.env['hr.contract'].sudo().search([('employee_id', '=', emp.id)],
                                                            order='write_date desc, id desc', limit=1)
            stamps = [emp.write_date] + ([contract.write_date] if contract else [])
            if row.write_date and any(s and s > row.write_date for s in stamps):
                changed.append(row.id)
        return changed

    def get_list(self, payroll_id, page=1, per_page=100, search='', status_filter='', department=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1, 'net_pay_total': 0}
        self._seed_data(payroll)
        self._compute_payroll(payroll_id)
        domain = [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]
        if search:
            by_serial = self.env['hr.employee']._payroll_id_lookup(search)
            if search.strip().isdigit():
                # A number is the ID shown on screen: match that exactly.
                domain += [('employee_id', 'in', by_serial)]
            else:
                domain += ['|', '|', '|', ('employee_name', 'ilike', search), ('entry_id', 'ilike', search),
                           ('department', 'ilike', search),
                           ('employee_id.kredily_employee_code', 'ilike', search)]
        if status_filter:
            domain += [('payroll_status', '=', status_filter)]
        if department:
            domain += [('department', '=', department)]
        total = self.search_count(domain)
        offset = (page - 1) * per_page
        records = self._by_employee_order(domain)[offset:offset + per_page]
        pages = max(1, -(-total // per_page))
        net_total = sum(r.net_pay for r in self.search(domain))
        return {
            'changed_ids': self.changed_row_ids(payroll_id),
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
            by_key[(r.employee_id._payroll_id() or '').strip().lower()] = r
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

    def _lop_days(self):
        """LOP days entered for this employee in this payroll's Attendance entry."""
        self.ensure_one()
        entry = self.env['kredily.attendance.entry'].search([
            ('payroll_id', '=', self.payroll_id.id), ('employee_id', '=', self.employee_id.id)], limit=1)
        return entry.total_lop if entry else 0

    def _to_payout_dict(self):
        status_labels = {
            'paid': 'Paid', 'initiated': 'Initiated', 'failed': 'Failed',
            'unpaid': 'Unpaid', 'pending': 'Pending',
            'uncertain': 'Uncertain', 'approval_pending': 'Approval Pending',
        }
        return {
            'id': self.id,
            'entry_id': self.employee_id._payroll_id(self.entry_id),
            'emp_code': self.employee_id._payroll_id(),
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
            'payout_due': self._payout_due_date().strftime('%d-%b-%Y') if self.payroll_id.period_start else '',
            'payout_overdue': bool(self.payroll_id.period_start and self.payout_pay_status != 'paid'
                                   and self.payroll_status == 'completed'
                                   and fields.Date.today() > self._payout_due_date()),
        }

    def _payout_due_date(self):
        """Salary for a pay cycle is paid on the company's Payout Date of the
        following month (Payout Settings > Payout Date)."""
        self.ensure_one()
        settings = self.env['kredily.payroll.settings'].get_settings()
        ps = self.payroll_id.period_start
        year, month = (ps.year, ps.month + 1) if ps.month < 12 else (ps.year + 1, 1)
        day = min(int(settings.get('payout_date') or 7), calendar.monthrange(year, month)[1])
        return date(year, month, day)

    @api.model
    def get_payout_list(self, payroll_id, page=1, per_page=20, search='', payment_mode=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1,
                    'counts': {}, 'net_pay_total': 0}
        self._seed_data(payroll)
        domain = [('payroll_id', '=', payroll_id), ('payroll_status', '=', 'completed'),
                  ('employee_id.active', '=', True)]
        if payment_mode:
            domain.append(('payment_mode', '=', payment_mode))
        if search:
            by_serial = self.env['hr.employee']._payroll_id_lookup(search)
            if search.strip().isdigit():
                domain += [('employee_id', 'in', by_serial)]
            else:
                domain += ['|', ('employee_name', 'ilike', search), ('entry_id', 'ilike', search)]
        total = self.search_count(domain)
        lim = per_page if per_page > 0 else total or 1
        offset = (page - 1) * lim
        records = self._by_employee_order(domain)[offset:offset + lim]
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
        """Set the employee's LOP *days* for this cycle (the figure on the
        Attendance entry that payroll reads) and recalculate. The row's `lop`
        column is the rupee amount derived from it, so it is never written
        directly - that value would be recomputed away."""
        record = self.browse(record_id)
        if not record.exists():
            return False
        if record.payroll_status == 'completed' and record.employee_id:
            raise UserError(
                'Payroll for %s is already run (locked), so LOP cannot be changed. '
                'Click REVERT to unlock this month, change the LOP, then CALCULATE and RUN PAYROLL again.'
                % (record.employee_name or 'this employee'))
        if record.payroll_status == 'pending' and record.employee_id:
            try:
                days = int(round(float(lop or 0)))
            except (TypeError, ValueError):
                days = 0
            days = max(days, 0)
            Att = self.env['kredily.attendance.entry']
            entry = Att.search([('payroll_id', '=', record.payroll_id.id),
                                ('employee_id', '=', record.employee_id.id)], limit=1)
            if entry:
                entry.write({'total_lop': days})
            else:
                Att.create({'payroll_id': record.payroll_id.id, 'employee_id': record.employee_id.id,
                            'employee_name': record.employee_name, 'total_lop': days})
            self._compute_payroll(record.payroll_id.id, employee_ids=[record.employee_id.id])
            record.invalidate_recordset()
        return record._to_dict()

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

        holidays = self._holidays_in_cycle(ps, settings)
        base_days = pay_base_days(settings, ps, holidays)
        cyc_start, cyc_end = cycle_dates(ps, settings.get('pay_cycle_from') or 1)

        # Attendance-engine feeds (nightly job + approvals), all inside the pay cycle:
        #  - penalties whose deduction order starts with Loss of Pay -> extra LOP days
        #  - approved overtime -> overtime pay (unless a manual overtime entry exists)
        #  - approved leave encashments -> extra earning
        # Comp-off is leave balance, not pay, so it never reaches payroll.
        penalty_lop_by_emp = {}
        for an in self.env['kredily.attendance.anomaly'].search([
                ('employee_id', 'in', emp_ids), ('date', '>=', cyc_start), ('date', '<=', cyc_end),
                ('penalty_type', '!=', 'none'), ('reverted', '=', False), ('lop_penalty_days', '>', 0)]):
            penalty_lop_by_emp[an.employee_id.id] = penalty_lop_by_emp.get(an.employee_id.id, 0.0) + an.lop_penalty_days
        auto_ot_min_by_emp = {}
        for cr in self.env['kredily.attendance.credit'].search([
                ('employee_id', 'in', emp_ids), ('kind', '=', 'overtime'), ('status', '=', 'approved'),
                ('date', '>=', cyc_start), ('date', '<=', cyc_end)]):
            auto_ot_min_by_emp[cr.employee_id.id] = auto_ot_min_by_emp.get(cr.employee_id.id, 0) + cr.overtime_minutes
        encash_days_by_emp = {}
        for en in self.env['kredily.leave.encashment'].search([
                ('employee_id', 'in', emp_ids), ('status', '=', 'approved'),
                ('decided_on', '>=', cyc_start), ('decided_on', '<=', cyc_end)]):
            encash_days_by_emp[en.employee_id.id] = encash_days_by_emp.get(en.employee_id.id, 0.0) + en.days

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
            penalty_lop = penalty_lop_by_emp.get(emp.id, 0.0) if emp else 0.0
            lop_days += penalty_lop
            # Joined part-way through the pay cycle: days before joining are unpaid.
            doj = emp.kredily_date_of_joining if emp else False
            if doj and cyc_start < doj <= cyc_end and not self._joins_after_cutoff(emp, ps, settings):
                lop_days += (doj - cyc_start).days
            per_day = (gross / base_days) if base_days else 0.0
            lop_amount = round(per_day * lop_days, 2)

            overtime_pay = overtime_by_emp.get(emp.id, 0.0) if emp else 0.0
            if emp and not overtime_pay and auto_ot_min_by_emp.get(emp.id):
                # 8h working day, single rate; a manual overtime entry wins.
                overtime_pay = round(per_day / 8.0 * auto_ot_min_by_emp[emp.id] / 60.0, 2)
            leave_encash = round(per_day * encash_days_by_emp.get(emp.id, 0.0), 2) if emp else 0.0
            adhoc_earn = adhoc_earn_by_name.get(row.employee_name, 0.0)
            adhoc_deduct = adhoc_deduct_by_name.get(row.employee_name, 0.0)

            # The company salary formula (kredily_salary_formula.standard_breakup)
            # decides Basic / HRA / PF / ESI / Special Allowance / Gross / Net
            # for everyone, whatever structure they are on. The assigned
            # structure is still evaluated for what the formula does not
            # cover: Professional Tax, Income Tax and any custom deduction.
            struct_amounts = {}
            extra_deduction = 0.0
            comp_candidates = []
            structure = contract.kredily_struct_id if contract else False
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
                        comp_candidates.append(rule_res)  # paid as recurring components below
                    elif (rule_res['category_code'] in ('GROSS', 'NET')
                          or rule_res['is_employer_contribution']
                          or rule_name_lower in ('gross', 'net', 'net salary', 'net pay')):
                        # Total / employer-side rows are not deductions: Gross and
                        # Net are subtotals of the structure, employer contributions
                        # are company cost. Adding them to net pay inflated it.
                        continue
                    else:
                        extra_deduction += amt

            # PF/ESI applicability: company-level has_pf/has_esi setting, plus
            # (only when individual overrides are allowed) each employee's own
            # "PF Override" / "ESI Override" toggle (Directory > Verify >
            # Individual PF & ESI Settings). ESI also needs CTC <= the ESI
            # wage limit.
            allow_override = settings.get('allow_individual_pf_esi_override', True)
            pf_has = bool(settings.get('has_pf', True) and effective_on(settings, 'pf_effective_date', ps))
            if allow_override and emp and (not emp.kredily_pf_applicable or emp.kredily_pf_override):
                pf_has = False
            esi_has = bool(settings.get('has_esi', True) and esi_wage_eligible(gross)
                           and effective_on(settings, 'esi_effective_date', ps))
            if allow_override and emp and (not emp.kredily_esi_applicable or emp.kredily_esi_override):
                esi_has = False

            comp_lines = self._evaluate_components(
                comp_candidates, emp, settings, ps, lop_days, base_days)
            comp_in_ctc_amt = sum(l['amount'] for l in comp_lines
                                  if l['kind'] != 'deduction' and l['in_ctc'] and not l['proof_pending'])
            esi_exempt_amt = sum(l['amount'] for l in comp_lines
                                 if l['kind'] != 'deduction' and l['in_ctc'] and not l['proof_pending']
                                 and not l['esi'])
            comp_ontop_amt = sum(l['amount'] for l in comp_lines
                                 if l['kind'] != 'deduction' and not l['in_ctc'] and not l['proof_pending'])
            comp_ontop_esi = sum(l['amount'] for l in comp_lines
                                 if l['kind'] != 'deduction' and not l['in_ctc'] and not l['proof_pending']
                                 and l['esi'])
            comp_deduct_amt = sum(l['amount'] for l in comp_lines if l['kind'] == 'deduction')
            ot_for_esi = 0.0 if is_on_hold else overtime_pay
            parts = standard_breakup(
                gross, pf_applicable=pf_has, esi_applicable=esi_has,
                comp_in_ctc=comp_in_ctc_amt, esi_exempt=esi_exempt_amt,
                **breakup_kwargs(settings, emp or None, da=struct_amounts.get('da', 0.0),
                                 esi_overtime=ot_for_esi + comp_ontop_esi))
            comp_in_ctc_amt = parts['comp_in_ctc']
            for l in comp_lines:
                l['paid'] = (0.0 if l['proof_pending'] else l['amount'])
            basic = round(parts['basic'], 2)
            hra = 0.0
            da_amount = round(parts['da'], 2)
            hotel_allowance = medical_allowance = petrol = petrol_allowance_1 = 0.0
            pf_employer = round(parts['pf_employer'], 2)
            pf_employee = round(parts['pf_employee'], 2)
            esi_employer = round(parts['esi_employer'], 2)
            esi_employee = round(parts['esi_employee'], 2)
            special_allowance = round(parts['special_allowance'], 2)
            formula_gross = round(parts['gross'] + comp_ontop_amt, 2)
            net_pay_baseline = round(formula_gross - (pf_employee + esi_employee), 2)
            joins_next_cycle = self._joins_after_cutoff(emp, ps, settings)

            pt = 0.0
            pt_state = ''
            if emp and settings.get('has_pt', False) and effective_on(settings, 'pt_effective_date', ps):
                if (emp.id, 'pt') in override_by_emp_tab:
                    pt = override_by_emp_tab[(emp.id, 'pt')]
                else:
                    earned = formula_gross - lop_amount + (0.0 if is_on_hold else overtime_pay) + adhoc_earn
                    pt, pt_state = self._slab_pt(emp, settings, ps, earned)
                    if not pt_state and 'pt' in struct_amounts:
                        pt = round(abs(struct_amounts['pt']), 2)

            if emp and (emp.id, 'income_tax') in override_by_emp_tab:
                income_tax = override_by_emp_tab[(emp.id, 'income_tax')]
            elif 'income_tax' in struct_amounts:
                income_tax = round(abs(struct_amounts['income_tax']), 2)
            else:
                income_tax = 0.0

            reimbursement_amt = 0.0
            if emp and not is_on_hold and not joins_next_cycle:
                _rc_start, _rc_end = cycle_dates(ps, settings.get('pay_cycle_from') or 1)
                reimbursement_amt = round(sum(self.env['kredily.expense.claim'].sudo().search([
                    ('employee_id', '=', emp.id), ('status', '=', 'reimbursed'),
                    ('payout_mode', '=', 'payroll'),
                    ('reimbursed_date', '>=', _rc_start), ('reimbursed_date', '<=', _rc_end)]).mapped('amount')), 2)
            loan_emi_amt = 0.0
            if emp and not is_on_hold and not joins_next_cycle:
                loan_emi_amt, _loan_lines = self.env['kredily.loan'].emi_due(emp, ps)
            net_pay = round(net_pay_baseline - lop_amount + overtime_pay + adhoc_earn - adhoc_deduct
                            + leave_encash
                            - comp_deduct_amt + reimbursement_amt
                            - pt - income_tax + extra_deduction - loan_emi_amt, 2)

            # On Hold freezes payment (no LOP/overtime applied, Net Pay is 0
            # since nothing is being paid out this cycle) but the salary
            # breakdown itself - Basic/HRA/Special Allowance/PF/ESI - stays
            # the normally-computed reference value, since it reflects the
            # employee's CTC/structure, not whether they're being paid.
            new_vals = {
                'gross': (round(formula_gross + (0.0 if is_on_hold else overtime_pay) + adhoc_earn
                          + leave_encash + reimbursement_amt, 2) if ctc_known else row.gross),
                'basic': basic,
                'hra': hra,
                'da': da_amount,
                'comp_ontop': comp_ontop_amt,
                'comp_in_ctc': comp_in_ctc_amt,
                'comp_deduction': comp_deduct_amt,
                'comp_taxable': sum(l['paid'] for l in comp_lines
                                    if l['kind'] != 'deduction' and l['taxable']),
                'comp_breakup': json.dumps(comp_lines) if comp_lines else False,
                'pt_location': pt_state or row.pt_location or '',
                'hotel_allowance': hotel_allowance,
                'medical_allowance': medical_allowance,
                'petrol': petrol,
                'petrol_allowance_1': petrol_allowance_1,
                'special_allowance': special_allowance,
                'working_days': '%g/%d' % (max(base_days - lop_days, 0), base_days),
                'lop': 0.0 if is_on_hold else lop_amount,
                'overtime': 0.0 if is_on_hold else overtime_pay,
                'leave_encashment': 0.0 if is_on_hold else leave_encash,
                'penalty_lop_days': penalty_lop,
                'pf_employee': pf_employee,
                'pf_employer': pf_employer,
                'esi_employee': esi_employee,
                'esi_employer': esi_employer,
                'pt': pt,
                'income_tax': income_tax,
                # Nothing is paid this cycle for a held salary, a joiner deferred to the next
                # cycle, or an employee with no CTC yet; their breakup stays as a reference.
                'net_pay': 0.0 if (is_on_hold or joins_next_cycle or not gross) else net_pay,
                'loan_emi': loan_emi_amt,
                'reimbursement_amt': reimbursement_amt,
                'pay_status': ('On Hold' if is_on_hold else JOINS_NEXT_CYCLE if joins_next_cycle
                               else NO_SALARY if not gross else ''),
            }
            # Only hit the DB for rows whose computed values actually changed.
            changed = {
                k: v for k, v in new_vals.items()
                if (abs((row[k] or 0.0) - v) > 0.004 if isinstance(v, float) else (row[k] or '') != (v or ''))
            }
            if changed:
                row.write(changed)

    @api.model
    def payroll_insights(self, months=6):
        """Trend + breakdown figures for the Payroll Insights tab, built from
        finalized (completed) pay register rows of the latest payroll months."""
        payrolls = self.env['kredily.payroll'].search([], order='period_start desc', limit=months)
        payrolls = payrolls.sorted('period_start')
        trend = []
        for p in payrolls:
            rows = self._completed_rows(p.ids)
            trend.append({
                'label': p.period_start.strftime('%b %Y'),
                'headcount': len(rows),
                'gross': round(sum(rows.mapped('gross')), 2),
                'net': round(sum(rows.mapped('net_pay')), 2),
                'lop': round(sum(rows.mapped('lop')), 2),
                'overtime': round(sum(rows.mapped('overtime')), 2),
                'encashment': round(sum(rows.mapped('leave_encashment')), 2),
                'pf': round(sum(rows.mapped('pf_employee')) + sum(rows.mapped('pf_employer')), 2),
                'esi': round(sum(rows.mapped('esi_employee')) + sum(rows.mapped('esi_employer')), 2),
                'pt': round(sum(rows.mapped('pt')), 2),
                'tds': round(sum(rows.mapped('income_tax')), 2),
            })
        # Months with no finalized rows (future / not run yet) are noise.
        trend = [t for t in trend if t['headcount']]
        latest = payrolls.filtered(lambda p: p.period_start.strftime('%b %Y') == trend[-1]['label'])[-1:] if trend else payrolls[:0]
        depts = {}
        if latest:
            for r in self._completed_rows(latest.ids):
                name = r.employee_id.department_id.name if (r.employee_id and r.employee_id.department_id) else 'Unassigned'
                d = depts.setdefault(name, {'name': name, 'headcount': 0, 'net': 0.0})
                d['headcount'] += 1
                d['net'] += r.net_pay
        dept_rows = sorted(depts.values(), key=lambda d: -d['net'])
        for d in dept_rows:
            d['net'] = round(d['net'], 2)
        change = None
        if len(trend) >= 2 and trend[-2]['net']:
            change = round((trend[-1]['net'] - trend[-2]['net']) / trend[-2]['net'] * 100, 1)
        return {
            'trend': trend,
            'latest': trend[-1] if trend else None,
            'net_change_pct': change,
            'departments': dept_rows,
            'max_net': max([t['net'] for t in trend] or [0]),
        }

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
            if new_status == 'paid' and record.payout_pay_status != 'paid':
                record._debit_bank_ledger()
            elif record.payout_pay_status == 'paid' and new_status != 'paid':
                record._debit_bank_ledger(reverse=True)
            record.write(vals)
            return record._to_payout_dict()
        return False

    def _debit_bank_ledger(self, reverse=False):
        """Paying through an enabled bank integration debits its ledger."""
        self.ensure_one()
        mode = (self.payment_mode or '').lower()
        provider = 'kredpay' if 'kredpay' in mode else ('icici' if 'icici' in mode else '')
        if not provider or not self.net_pay:
            return
        label = 'Salary %s - %s' % (self.payroll_id.name or '', self.employee_name)
        if reverse:
            self.env['kredily.bank.account'].credit_payout(provider, self.net_pay, 'Reversal: ' + label)
            return
        self.env['kredily.bank.account'].debit_payout(
            provider, self.net_pay, label, check_balance=(provider == 'kredpay'))

    @api.model
    def build_bank_file(self, payroll_id):
        """Bulk payment sheet (CSV) for completed, still-unpaid salaries that
        have bank details - upload it to the bank's corporate portal."""
        rows = self.search([('payroll_id', '=', payroll_id), ('payroll_status', '=', 'completed'),
                            ('payout_pay_status', '!=', 'paid'), ('net_pay', '>', 0),
                            ('employee_id.active', '=', True)])
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        out = io.StringIO()
        import csv
        w = csv.writer(out)
        w.writerow(['Beneficiary Name', 'Beneficiary Account No', 'IFSC', 'Amount', 'Payment Mode',
                    'Narration', 'Employee ID'])
        count = skipped = 0
        for r in rows:
            if not (r.bank_account and r.ifsc_code):
                skipped += 1
                continue
            mode = 'RTGS' if r.net_pay >= 200000 else 'NEFT'
            w.writerow([r.employee_name, r.bank_account, r.ifsc_code, '%.2f' % r.net_pay, mode,
                        'Salary %s' % (payroll.name or ''), r.employee_id._payroll_id(r.entry_id)])
            count += 1
        return 'SalaryPayout_%s.csv' % (payroll.name or payroll_id).replace(' ', '_'), out.getvalue().encode('utf-8'), count, skipped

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

    def _payslip_pdf(self, fmt=None):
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

        pay_settings = self.env['kredily.payroll.settings'].get_settings()
        show_decimals = bool(pay_settings.get('decimal_payslip'))
        theme = payslip_theme(fmt or pay_settings.get('payslip_format'))
        accent = colors.HexColor(theme['accent'])
        tint = colors.Color(1 - (1 - accent.red) * 0.15, 1 - (1 - accent.green) * 0.15,
                            1 - (1 - accent.blue) * 0.15)
        base_font, bold_font = theme['font'], theme['bold']

        def fmt(v):
            amount = round(float(v or 0), 2)
            sign = '-' if amount < 0 else ''
            whole, _, frac = ('%.2f' % abs(amount)).partition('.')
            if not show_decimals:
                whole, frac = str(int(round(abs(float(v or 0))))), ''
            s = whole
            if len(s) > 3:
                last3, rest = s[-3:], s[:-3]
                groups = []
                while len(rest) > 2:
                    groups.insert(0, rest[-2:])
                    rest = rest[:-2]
                if rest:
                    groups.insert(0, rest)
                s = ','.join(groups) + ',' + last3
            return sign + s + ('.' + frac if show_decimals else '')

        earnings = [
            ('Basic', self.basic), ('HRA', self.hra), ('DA', self.da), ('Overtime', self.overtime),
            ('PETROL', self.petrol), ('Hotel Allowance', self.hotel_allowance),
            ('Medical Allowance', self.medical_allowance),
            ('Petrol Allowance 1', self.petrol_allowance_1),
            ('Special Allowances', self.special_allowance),
        ]
        comps = self._components()
        earnings += [(c['name'], c['amount']) for c in comps
                     if c['kind'] != 'deduction' and not c.get('proof_pending')]
        earnings = [(l, v) for l, v in earnings if v]
        total_earnings = sum(v for _, v in earnings)

        deductions = [
            ('PF Employee', self.pf_employee), ('ESI Employee', self.esi_employee),
            ('PT', self.pt), ('Income Tax', self.income_tax),
        ]
        deductions += [(c['name'], c['amount']) for c in comps if c['kind'] == 'deduction']
        deductions = [(l, v) for l, v in deductions if v]
        total_deductions = sum(v for _, v in deductions)

        if theme['format'] == '1':
            # Format 1 is the layout of the original Kredily payslip.
            return self._payslip_pdf_kredily(company, month_name, year, earnings, deductions,
                                             total_earnings, total_deductions)

        styles = getSampleStyleSheet()
        title_style = ParagraphStyle('title', parent=styles['Heading1'], alignment=TA_CENTER, fontSize=15,
                                     fontName=bold_font)
        if theme['header'] == 'band':
            title_style = ParagraphStyle('title', parent=title_style, textColor=colors.white,
                                         alignment=0, leading=20)
        addr_style = ParagraphStyle('addr', parent=styles['Normal'], alignment=TA_CENTER, fontSize=8, textColor=colors.HexColor('#555555'))
        month_style = ParagraphStyle('month', parent=styles['Heading2'], alignment=TA_CENTER, fontSize=11,
                                     fontName=bold_font, textColor=accent)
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
        if theme['header'] == 'band':
            head = Table([[Paragraph(company.name or 'Company', title_style)]], colWidths=[174 * mm])
            head.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), accent),
                                      ('LEFTPADDING', (0, 0), (-1, -1), 10),
                                      ('TOPPADDING', (0, 0), (-1, -1), 8),
                                      ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
            elements.append(head)
        elif theme['header'] == 'boxed':
            head = Table([[Paragraph(company.name or 'Company', title_style)]], colWidths=[174 * mm])
            head.setStyle(TableStyle([('BOX', (0, 0), (-1, -1), 1.2, accent),
                                      ('TOPPADDING', (0, 0), (-1, -1), 6),
                                      ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]))
            elements.append(head)
        else:
            elements.append(Paragraph(company.name or 'Company', title_style))
        addr_bits = [company.street, company.city, company.state_id.name if company.state_id else '', company.zip]
        addr = ', '.join(b for b in addr_bits if b)
        if addr:
            elements.append(Paragraph(addr, addr_style))
        elements.append(Spacer(1, 8))
        elements.append(Paragraph(f'Payslip for the Month of {month_name}, {year}', month_style))
        if payroll and payroll.period_start:
            cyc_start, cyc_end = cycle_dates(payroll.period_start, pay_settings.get('pay_cycle_from') or 1)
            elements.append(Paragraph(
                f"Pay period: {cyc_start.strftime('%d %b %Y')} - {cyc_end.strftime('%d %b %Y')}", note_style))
        elements.append(Spacer(1, 10))

        emp_code = self.employee_id._payroll_id()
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
            ('FONTNAME', (0, 0), (-1, -1), base_font),
            ('FONTNAME', (0, 0), (0, -1), bold_font),
            ('FONTNAME', (2, 0), (2, -1), bold_font),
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
                ('FONTNAME', (0, 0), (-1, -1), base_font),
                ('BACKGROUND', (0, 0), (-1, 0), accent if theme['table'] == 'solid' else tint),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white if theme['table'] == 'solid' else accent),
                ('FONTNAME', (0, 0), (-1, 0), bold_font),
                ('FONTNAME', (0, -1), (-1, -1), bold_font),
                ('LINEABOVE', (0, -1), (-1, -1), 0.75, accent),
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
            ('FONTNAME', (0, 0), (-1, -1), bold_font),
            ('ALIGN', (1, 0), (1, 0), 'RIGHT'),
            ('TEXTCOLOR', (0, 0), (-1, -1), accent),
        ]))
        elements.append(net_table)
        elements.append(Spacer(1, 6))
        elements.append(Paragraph(f'(Rupees {self._number_to_words_indian(self.net_pay)})', styles['Normal']))
        elements.append(Spacer(1, 16))
        elements.append(Paragraph('This is a system generated payslip and does not require signature.', note_style))

        doc.build(elements)
        return buf.getvalue()

    def _payslip_pdf_kredily(self, company, month_name, year, earnings, deductions,
                             total_earnings, total_deductions):
        """Payslip laid out exactly like the original Kredily PDF: logo left with the
        company name and address centred, a boxed employee block, one boxed
        Earnings | Deductions table, amounts with one decimal and the Net Pay line."""
        import base64
        import io
        from reportlab.lib import colors
        from reportlab.lib.enums import TA_CENTER
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle
        from reportlab.lib.units import mm
        from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

        black = colors.black
        money = lambda v: '%.1f' % round(float(v or 0), 1)
        W = 174 * mm

        title = ParagraphStyle('kt', fontName='Helvetica', fontSize=19, leading=24, alignment=TA_CENTER)
        addr = ParagraphStyle('ka', fontName='Helvetica', fontSize=10, leading=14, alignment=TA_CENTER)
        month = ParagraphStyle('km', fontName='Helvetica', fontSize=15, leading=20, alignment=TA_CENTER)
        foot = ParagraphStyle('kf', fontName='Helvetica', fontSize=11, leading=14, alignment=TA_CENTER)
        words = ParagraphStyle('kw', fontName='Helvetica', fontSize=8.5, leading=11)

        buf = io.BytesIO()
        doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=16 * mm, bottomMargin=16 * mm,
                                leftMargin=18 * mm, rightMargin=18 * mm)
        els = []

        addr_bits = [company.street, company.street2, company.city,
                     company.state_id.name if company.state_id else '', company.zip]
        addr_text = ', '.join(b for b in addr_bits if b)
        logo = ''
        if company.logo:
            try:
                logo = Image(io.BytesIO(base64.b64decode(company.logo)), width=28 * mm, height=28 * mm,
                             kind='proportional')
                logo.hAlign = 'LEFT'
            except Exception:
                logo = ''
        text_block = [Paragraph(company.name or 'Company', title)]
        if addr_text:
            text_block.append(Paragraph(addr_text, addr))
        head = Table([[logo, text_block, '']], colWidths=[34 * mm, 106 * mm, 34 * mm])
        head.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                                  ('LEFTPADDING', (0, 0), (-1, -1), 0),
                                  ('RIGHTPADDING', (0, 0), (-1, -1), 0)]))
        els += [head, Spacer(1, 12), Paragraph('Payslip for the Month of %s, %s' % (month_name, year), month),
                Spacer(1, 12)]

        lop_total = float(self._lop_days() or 0) + float(self.penalty_lop_days or 0)
        wd = (self.working_days or '').split('/')[0].strip()
        try:
            wd = '%g' % float(wd)
        except ValueError:
            pass
        info = [
            ['Name', ': %s' % (self.employee_name or ''), 'Employee ID', ': %s' % (self.employee_id._payroll_id() or '')],
            ['Designation', ': %s' % (self.designation or ''), 'Bank Name', ': %s' % (self.bank_name or '')],
            ['Department', ': %s' % (self.department or ''), 'Bank Account No', ': %s' % (self.bank_account or '')],
            ['Location', ': %s' % (self.location or ''), 'PAN No', ': %s' % (self.pan_number or '')],
            ['Effective Work Days', ': %s' % wd, '', ''],
            ['LOP', ': %s' % money(lop_total), '', ''],
        ]
        info_t = Table(info, colWidths=[41.5 * mm, 45.5 * mm, 41.5 * mm, 45.5 * mm])
        info_t.setStyle(TableStyle([
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'), ('FONTSIZE', (0, 0), (-1, -1), 9),
            ('BOX', (0, 0), (-1, -1), 1, black), ('LINEAFTER', (1, 0), (1, -1), 1, black),
            ('TOPPADDING', (0, 0), (-1, -1), 4.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 4.5),
            ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ]))
        els += [info_t, Spacer(1, 12)]

        n = max(len(earnings), len(deductions), 1)
        rows = [['Earnings', 'Amount', 'Deductions', 'Amount']]
        for i in range(n):
            e = earnings[i] if i < len(earnings) else ('', None)
            d = deductions[i] if i < len(deductions) else ('', None)
            rows.append([e[0], money(e[1]) if e[1] is not None else '',
                         d[0], money(d[1]) if d[1] is not None else ''])
        rows.append(['Total Earnings (Rs)', money(total_earnings), 'Total Deductions (Rs)', money(total_deductions)])
        ed = Table(rows, colWidths=[60 * mm, 27 * mm, 60 * mm, 27 * mm])
        last = len(rows) - 1
        ed.setStyle(TableStyle([
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'), ('FONTSIZE', (0, 0), (-1, -1), 9),
            ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
            ('ALIGN', (1, 0), (1, -1), 'RIGHT'), ('ALIGN', (3, 0), (3, -1), 'RIGHT'),
            ('BOX', (0, 0), (-1, -1), 1, black), ('LINEAFTER', (1, 0), (1, -1), 1, black),
            ('LINEBELOW', (0, 0), (-1, 0), 1, black), ('LINEABOVE', (0, last), (-1, last), 1, black),
            ('TOPPADDING', (0, 0), (-1, -1), 4.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 4.5),
            ('LEFTPADDING', (0, 0), (-1, -1), 5), ('RIGHTPADDING', (0, 0), (-1, -1), 5),
        ]))
        els += [ed, Spacer(1, 6)]

        net = Table([['Net Pay For The Month', ': %s' % money(self.net_pay)]], colWidths=[55 * mm, 32 * mm])
        net.setStyle(TableStyle([
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica-Bold'), ('FONTSIZE', (0, 0), (-1, -1), 9),
            ('ALIGN', (1, 0), (1, 0), 'RIGHT'), ('LEFTPADDING', (0, 0), (0, 0), 3),
            ('RIGHTPADDING', (1, 0), (1, 0), 5),
        ]))
        net.hAlign = 'LEFT'
        els += [net, Spacer(1, 14),
                Paragraph('(Rupees %s)' % self._number_to_words_indian(self.net_pay), words),
                Spacer(1, 22)]
        rule = Table([['']], colWidths=[W - 24 * mm], rowHeights=[1])
        rule.setStyle(TableStyle([('LINEABOVE', (0, 0), (-1, 0), 1, black)]))
        els += [rule, Spacer(1, 12),
                Paragraph('This is a system generated payslip and does not require signature.', foot)]
        doc.build(els)
        return buf.getvalue()

    @api.model
    def _joins_after_cutoff(self, emp, period_start, settings):
        """True when the employee joined in this payroll's pay cycle after the
        company's DOJ cut-off day - their first salary runs next cycle."""
        doj = emp.kredily_date_of_joining if emp else False
        cutoff = int(settings.get('doj_cutoff') or 0)
        if not (doj and cutoff):
            return False
        cs, ce = cycle_dates(period_start, settings.get('pay_cycle_from') or 1)
        # Joined after this cycle ends: not payable this cycle either.
        if doj > ce:
            return True
        return bool(cs <= doj <= ce and (doj - cs).days + 1 > cutoff)

    @api.model
    def run_payroll(self, payroll_id, record_ids=None):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        pay_settings = self.env['kredily.payroll.settings'].get_settings()
        if payroll.period_start and not effective_on(pay_settings, 'payroll_effective_date', payroll.period_start):
            raise UserError('Payroll is effective from %s. Earlier months cannot be run.'
                            % pay_settings.get('payroll_effective_date'))
        self._compute_payroll(payroll_id, record_ids=record_ids)
        domain = [('payroll_id', '=', payroll_id), ('payroll_status', '=', 'pending'),
                  ('employee_id.active', '=', True), ('pay_status', 'not in', [JOINS_NEXT_CYCLE, NO_SALARY])]
        if record_ids:
            domain.append(('id', 'in', record_ids))
        processed = self.search(domain)
        processed.write({'payroll_status': 'completed'})
        recovered_emps = processed.filtered(lambda r: r.loan_emi > 0).mapped('employee_id').ids
        if recovered_emps:
            self.env['kredily.loan'].set_period_recovered(payroll.period_start, recovered_emps, True)
        Audit = self.env['kredily.compliance.audit.log']
        if processed:
            Audit.record('Calculate Monthly Salary', len(processed))
            pf_rows = processed.filtered(lambda r: r.pf_employee > 0 or r.pf_employer > 0)
            if pf_rows:
                Audit.record('PF Processing', len(pf_rows))
            esi_rows = processed.filtered(lambda r: r.esi_employee > 0 or r.esi_employer > 0)
            if esi_rows:
                Audit.record('ESI Processing', len(esi_rows))
        return True

    @api.model
    def revert_payroll(self, payroll_id):
        reverted = self.search([('payroll_id', '=', payroll_id), ('payroll_status', '=', 'completed'),
                                ('employee_id.active', '=', True)])
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        loan_emps = reverted.filtered(lambda r: r.loan_emi > 0).mapped('employee_id').ids
        if loan_emps and payroll.period_start:
            self.env['kredily.loan'].set_period_recovered(payroll.period_start, loan_emps, False)
        reverted.write({'payroll_status': 'pending'})
        if reverted:
            self.env['kredily.compliance.audit.log'].record('Revert Payroll', len(reverted))
        return True

    # ── Compliance file exports (PF ECR / ESI challan / TDS 24Q) ─────────────
    @api.model
    def build_compliance_file(self, kind, payroll_id):
        """Return (filename, xlsx_bytes, employee_count) for a Filings & Challans card.

        Raises UserError when there is nothing to export so the caller can show a
        readable message instead of handing the user an empty file.
        """
        payroll = self.env['kredily.payroll'].browse(int(payroll_id))
        if not payroll.exists() or not payroll.period_start:
            raise UserError(_('Payroll not found.'))
        builders = {
            'pf_challan': self._xlsx_pf_ecr,
            'esi_challan': self._xlsx_esi_challan,
            'tds_24q': self._xlsx_tds_24q,
        }
        if kind not in builders:
            raise UserError(_('Unknown compliance file: %s') % kind)
        return builders[kind](payroll)

    @api.model
    def _new_workbook(self):
        import xlsxwriter
        output = io.BytesIO()
        # strings_to_formulas off: employee names/IDs starting with "=" must stay text.
        workbook = xlsxwriter.Workbook(output, {'in_memory': True, 'strings_to_formulas': False})
        fmts = {
            'hdr': workbook.add_format({'bold': True, 'bg_color': '#EEF0F6', 'border': 1, 'align': 'center',
                                        'valign': 'vcenter', 'text_wrap': True}),
            'txt': workbook.add_format({'border': 1}),
            'num': workbook.add_format({'border': 1, 'num_format': '#,##0.00'}),
            'int': workbook.add_format({'border': 1, 'num_format': '0'}),
            'tot': workbook.add_format({'bold': True, 'border': 1, 'top': 2, 'num_format': '#,##0.00'}),
            'tot_lbl': workbook.add_format({'bold': True, 'border': 1, 'top': 2}),
        }
        return output, workbook, fmts

    @api.model
    def _completed_rows(self, payroll_ids):
        return self.search([
            ('payroll_id', 'in', payroll_ids),
            ('payroll_status', '=', 'completed'),
            ('employee_id.active', '=', True),
        ], order='employee_name asc')

    @api.model
    def _lop_days_by_employee(self, payroll_id):
        entries = self.env['kredily.attendance.entry'].search([('payroll_id', '=', payroll_id)])
        out = {e.employee_id.id: e.total_lop for e in entries if e.employee_id}
        # Penalty LOP days (stored on the register row when payroll runs) count too.
        for r in self.search([('payroll_id', '=', payroll_id), ('penalty_lop_days', '>', 0)]):
            if r.employee_id:
                out[r.employee_id.id] = out.get(r.employee_id.id, 0) + r.penalty_lop_days
        return out

    @api.model
    def _xlsx_pf_ecr(self, payroll):
        rows = self._completed_rows(payroll.ids).filtered(lambda r: r.pf_employee > 0 or r.pf_employer > 0)
        if not rows:
            raise UserError(_('No PF contributions found for %s. Run payroll for this month first.') % payroll.name)
        capped = self.env['kredily.payroll.settings'].get_settings().get('pf_ceiling', True)
        lop_days = self._lop_days_by_employee(payroll.id)

        output, wb, f = self._new_workbook()
        ws = wb.add_worksheet('PF ECR')
        headers = ['UAN', 'Member Name', 'Gross Wages', 'EPF Wages', 'EPS Wages', 'EDLI Wages',
                   'EPF Contribution Remitted (EE Share)', 'EPS Contribution Remitted',
                   'EPF EPS Diff Remitted (ER Share)', 'NCP Days', 'Refund of Advances']
        for c, h in enumerate(headers):
            ws.write(0, c, h, f['hdr'])
            ws.set_column(c, c, 18 if c != 1 else 28)
        ws.set_row(0, 34)

        totals = [0.0] * 5
        missing_uan = []
        for i, r in enumerate(rows, start=1):
            epf_wages = min(r.basic, 25000.0) if capped else r.basic
            eps_wages = min(r.basic, 15000.0)
            edli_wages = min(r.basic, 15000.0)
            ee_share = round(r.pf_employee)
            eps_share = min(round(eps_wages * 0.0833), 1250)
            er_diff = max(round(r.pf_employer) - eps_share, 0)
            ncp = int(round(lop_days.get(r.employee_id.id, 0)))
            ws.write(i, 0, r.uan_number or '', f['txt'])
            ws.write(i, 1, r.employee_name or '', f['txt'])
            for c, v in enumerate([round(r.gross), round(epf_wages), round(eps_wages), round(edli_wages),
                                   ee_share, eps_share, er_diff], start=2):
                ws.write_number(i, c, v, f['int'])
            ws.write_number(i, 9, ncp, f['int'])
            ws.write_number(i, 10, 0, f['int'])
            totals[0] += ee_share
            totals[1] += eps_share
            totals[2] += er_diff
            totals[3] += epf_wages
            totals[4] += edli_wages
            if not r.uan_number:
                missing_uan.append(r.employee_name)
        t = len(rows) + 1
        ws.write(t, 1, 'Total', f['tot_lbl'])
        ws.write_number(t, 6, totals[0], f['tot'])
        ws.write_number(t, 7, totals[1], f['tot'])
        ws.write_number(t, 8, totals[2], f['tot'])
        ws.freeze_panes(1, 2)

        # EPFO challan is paid account-wise: A/c 01 EPF (EE 12% + ER 3.67%),
        # A/c 10 EPS (8.33%), A/c 02 admin charges and A/c 21 EDLI (0.5% each).
        admin = max(round(totals[3] * PF_ADMIN_PCT), 500)
        edli = round(totals[4] * EDLI_PCT)
        ac01 = totals[0] + totals[2]
        sm = wb.add_worksheet('Challan Summary')
        sm.set_column(0, 0, 44)
        sm.set_column(1, 1, 18)
        summary = [
            ('Month', payroll.name, None),
            ('Members', len(rows), 'int'),
            ('A/c 01 - EPF (EE share + ER share)', ac01, 'int'),
            ('A/c 10 - EPS (pension)', totals[1], 'int'),
            ('A/c 02 - EPF admin charges (0.5%, min 500)', admin, 'int'),
            ('A/c 21 - EDLI (0.5%)', edli, 'int'),
            ('Total challan amount', ac01 + totals[1] + admin + edli, 'int'),
        ]
        for i, (label, val, kind) in enumerate(summary):
            sm.write(i, 0, label, f['tot_lbl'])
            if kind:
                sm.write_number(i, 1, val, f['int'])
            else:
                sm.write(i, 1, val, f['txt'])

        if missing_uan:
            ws2 = wb.add_worksheet('Missing UAN')
            ws2.write(0, 0, 'Employees without a UAN (ECR upload will reject these rows)', f['hdr'])
            ws2.set_column(0, 0, 60)
            for i, name in enumerate(missing_uan, start=1):
                ws2.write(i, 0, name or '', f['txt'])
        wb.close()
        return 'PF_ECR_%s.xlsx' % payroll.period_start.strftime('%b-%Y'), output.getvalue(), len(rows)

    @api.model
    def _xlsx_esi_challan(self, payroll):
        rows = self._completed_rows(payroll.ids).filtered(lambda r: r.esi_employee > 0 or r.esi_employer > 0)
        if not rows:
            raise UserError(_('No ESI contributions found for %s. Run payroll for this month first.') % payroll.name)
        days_in_month = calendar.monthrange(payroll.period_start.year, payroll.period_start.month)[1]
        lop_days = self._lop_days_by_employee(payroll.id)

        output, wb, f = self._new_workbook()
        ws = wb.add_worksheet('ESIC Contribution')
        headers = ['IP Number (10 Digits)', 'IP Name', 'No of Days for which wages paid/payable during the month',
                   'Total Monthly Wages', 'Reason Code for Zero workings days (numeric only)',
                   'Last Working Day']
        for c, h in enumerate(headers):
            ws.write(0, c, h, f['hdr'])
            ws.set_column(c, c, 22 if c != 1 else 28)
        ws.set_row(0, 48)

        emp_total = er_total = 0.0
        for i, r in enumerate(rows, start=1):
            days_paid = max(days_in_month - int(round(lop_days.get(r.employee_id.id, 0))), 0)
            ws.write(i, 0, r.esic_number or '', f['txt'])
            ws.write(i, 1, r.employee_name or '', f['txt'])
            ws.write_number(i, 2, days_paid, f['int'])
            ws.write_number(i, 3, round(max(r.gross - r.overtime, 0)), f['int'])
            ws.write(i, 4, '' if days_paid else 0, f['txt'])
            ws.write(i, 5, '', f['txt'])
            emp_total += r.esi_employee
            er_total += r.esi_employer
        ws.freeze_panes(1, 2)

        sm = wb.add_worksheet('Challan Summary')
        sm.set_column(0, 0, 34)
        sm.set_column(1, 1, 18)
        for i, (label, val, fmt) in enumerate([
            ('Month', payroll.name, 'txt'),
            ('Insured persons', len(rows), 'int'),
            ("Employees' contribution", round(emp_total), 'int'),
            ("Employer's contribution", round(er_total), 'int'),
            ('Total challan amount', round(emp_total) + round(er_total), 'int'),
        ]):
            sm.write(i, 0, label, f['tot_lbl'])
            if fmt == 'txt':
                sm.write(i, 1, val, f['txt'])
            else:
                sm.write_number(i, 1, val, f['int'])
        wb.close()
        return 'ESI_Challan_%s.xlsx' % payroll.period_start.strftime('%b-%Y'), output.getvalue(), len(rows)

    @api.model
    def _xlsx_tds_24q(self, payroll):
        ps = payroll.period_start
        # Indian financial-year quarters: Apr-Jun, Jul-Sep, Oct-Dec, Jan-Mar.
        q_start_month = 4 + ((ps.month - 4) // 3) * 3 if ps.month >= 4 else 1
        q_start = ps.replace(month=q_start_month, day=1)
        if q_start_month + 3 > 12:
            q_end = q_start.replace(year=q_start.year + 1, month=1)
        else:
            q_end = q_start.replace(month=q_start_month + 3)
        payrolls = self.env['kredily.payroll'].search([
            ('period_start', '>=', q_start), ('period_start', '<', q_end)], order='period_start asc')
        rows = self._completed_rows(payrolls.ids)
        rows = rows.filtered(lambda r: r.gross > 0 or r.income_tax > 0)
        quarter_no = {4: 1, 7: 2, 10: 3, 1: 4}[q_start_month]
        fy_start = q_start.year if q_start_month >= 4 else q_start.year - 1
        label = 'Q%d FY %d-%02d' % (quarter_no, fy_start, (fy_start + 1) % 100)
        if not rows:
            raise UserError(_('No processed payroll found for %s. Run payroll for these months first.') % label)

        month_cols = [p for p in payrolls]
        output, wb, f = self._new_workbook()
        ws = wb.add_worksheet('Form 24Q Deductees')
        headers = ['Sr. No.', 'Employee Code', 'Employee Name', 'PAN']
        headers += ['TDS - %s' % p.period_start.strftime('%b %Y') for p in month_cols]
        headers += ['Gross Salary (Quarter)', 'Total TDS Deducted']
        for c, h in enumerate(headers):
            ws.write(0, c, h, f['hdr'])
            ws.set_column(c, c, 18 if c != 2 else 28)
        ws.set_row(0, 34)

        by_emp = {}
        for r in rows:
            key = r.employee_id.id
            rec = by_emp.setdefault(key, {'row': r, 'tds': {}, 'gross': 0.0})
            rec['tds'][r.payroll_id.id] = rec['tds'].get(r.payroll_id.id, 0.0) + r.income_tax
            rec['gross'] += r.gross
        grand_tds = grand_gross = 0.0
        for i, rec in enumerate(sorted(by_emp.values(), key=lambda x: x['row'].employee_name or ''), start=1):
            r = rec['row']
            ws.write_number(i, 0, i, f['int'])
            ws.write(i, 1, r.employee_id._payroll_id(r.entry_id), f['txt'])
            ws.write(i, 2, r.employee_name or '', f['txt'])
            ws.write(i, 3, r.pan_number or 'PANNOTAVBL', f['txt'])
            total_tds = 0.0
            for c, p in enumerate(month_cols, start=4):
                v = rec['tds'].get(p.id, 0.0)
                ws.write_number(i, c, round(v), f['int'])
                total_tds += v
            ws.write_number(i, 4 + len(month_cols), round(rec['gross']), f['int'])
            ws.write_number(i, 5 + len(month_cols), round(total_tds), f['int'])
            grand_tds += total_tds
            grand_gross += rec['gross']
        t = len(by_emp) + 1
        ws.write(t, 2, 'Total', f['tot_lbl'])
        ws.write_number(t, 4 + len(month_cols), round(grand_gross), f['tot'])
        ws.write_number(t, 5 + len(month_cols), round(grand_tds), f['tot'])
        ws.freeze_panes(1, 3)
        wb.close()
        return 'TDS_24Q_Q%d_FY%d-%02d.xlsx' % (quarter_no, fy_start, (fy_start + 1) % 100), output.getvalue(), len(by_emp)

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
            parts = standard_breakup(wage, pf_applicable=seed_pf, esi_applicable=seed_esi,
                                     **breakup_kwargs(seed_settings, emp))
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
