from odoo import models, fields, api

_COLORS = [
    '#4f46e5', '#16a34a', '#dc2626', '#2563eb', '#0891b2',
    '#7c3aed', '#d97706', '#059669', '#db2777', '#ea580c',
]


def _initials(name):
    parts = (name or '').split()
    return ''.join(p[0].upper() for p in parts[:2]) if parts else '??'


class KredilyPayRegister(models.Model):
    _name = 'kredily.pay.register'
    _description = 'Kredily Pay Register Entry'
    _order = 'payroll_status asc, id asc'

    entry_id = fields.Char(string='ID', readonly=True)
    payroll_id = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id = fields.Many2one('hr.employee', ondelete='set null')
    employee_name = fields.Char(string='Employee Name', required=True)
    avatar_initials = fields.Char(string='Initials', default='?')
    avatar_color = fields.Char(string='Avatar Color', default='#4f46e5')
    change_type = fields.Selection([
        ('new', 'New'),
        ('salary_struct_change', 'Salary Struct. Change'),
        ('lop_change', 'LOP Change'),
        ('bank_change', 'Bank Change'),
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

    def _to_dict(self):
        change_label = dict(self._fields['change_type'].selection).get(self.change_type, '')
        status_label = dict(self._fields['payroll_status'].selection).get(self.payroll_status, '')
        return {
            'id': self.id,
            'entry_id': self.entry_id,
            'emp_code': self.employee_id.kredily_employee_code if self.employee_id else '',
            'emp_id': self.employee_id.id if self.employee_id else None,
            'employee_name': self.employee_name,
            'avatar_initials': self.avatar_initials or _initials(self.employee_name),
            'avatar_color': self.avatar_color or '#4f46e5',
            'change_type': self.change_type,
            'change_label': change_label,
            'change_count': self.change_count,
            'location': self.location or '',
            'pt_location': self.pt_location or '',
            'department': self.department or '',
            'designation': self.designation or '',
            'pan_number': self.pan_number or '',
            'pf_number': self.pf_number or '',
            'esic_number': self.esic_number or '',
            'uan_number': self.uan_number or '',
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
    def get_list(self, payroll_id, page=1, per_page=100, search='', status_filter=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1, 'net_pay_total': 0}
        self._seed_data(payroll)
        domain = [('payroll_id', '=', payroll_id)]
        if search:
            domain += ['|', ('employee_name', 'ilike', search), ('entry_id', 'ilike', search)]
        if status_filter:
            domain += [('payroll_status', '=', status_filter)]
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
        }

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
        domain = [('payroll_id', '=', payroll_id), ('payroll_status', '=', 'completed')]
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
        records = self.search([('payroll_id', '=', payroll_id)])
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
            return record._to_dict()
        return False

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

    @api.model
    def run_payroll(self, payroll_id):
        self.search([('payroll_id', '=', payroll_id), ('payroll_status', '=', 'pending')]).write(
            {'payroll_status': 'completed'})
        return True

    @api.model
    def revert_payroll(self, payroll_id):
        self.search([('payroll_id', '=', payroll_id), ('payroll_status', '=', 'completed')]).write(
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
            gross = int(wage * 1.1) if wage else 0
            pf_employee = round(min(wage, 15000) * 0.12) if wage else 0
            pf_employer = pf_employee
            if wage and wage <= 21000:
                esi_employee = round(wage * 0.0075)
                esi_employer = round(wage * 0.0325)
            else:
                esi_employee = 0
                esi_employer = 0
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
                'pan_number': '',
                'pf_number': '',
                'esic_number': '',
                'uan_number': '',
                'bank_name': bank_name,
                'ifsc_code': ifsc_code,
                'bank_account': bank_account,
                'payment_mode': 'Bank Transfer' if bank_account else '',
                'working_days': '30/30',
                'payout_status': 'Pay',
                'gross': gross,
                'pay_status': '',
                'basic': 0.0,
                'hra': 0.0,
                'overtime': 0.0,
                'hotel_allowance': 0.0,
                'medical_allowance': 0.0,
                'petrol': 0.0,
                'petrol_allowance_1': 0.0,
                'special_allowance': 0.0,
                'income_tax': 0.0,
                'pf_employer': pf_employer,
                'pf_employee': pf_employee,
                'esi_employee': esi_employee,
                'esi_employer': esi_employer,
                'pt': 0.0,
                'lop': 0.0,
                'net_pay': wage,
                'payroll_status': 'pending',
                'has_payment_icon': False,
            })
