from odoo import fields, models

AVATAR_COLORS = [
    '#4A90D9','#E74C3C','#2ECC71','#9B59B6','#F39C12',
    '#1ABC9C','#E67E22','#3498DB','#16A085','#8E44AD',
]


class HrEmployeePayoutKredily(models.Model):
    _inherit = 'hr.employee'

    kredily_payment_mode = fields.Char(string='Payment Mode', default='')
    kredily_bank_account_holder_name = fields.Char(string="Account Holder's Name", default='')
    kredily_bank_effective_date = fields.Date(string='Bank Account Effective Date')
    kredily_bank_name = fields.Char(string='Bank Name', default='')
    kredily_city = fields.Char(string='City (Bank)', default='')
    kredily_branch_name = fields.Char(string='Branch Name', default='')
    kredily_ifsc_code = fields.Char(string='IFSC Code', default='')
    kredily_account_number = fields.Char(string='Account Number', default='')

    def get_payout_employee_list(self, search=''):
        domain = [('active', '=', True)]
        if search:
            domain.append(('name', 'ilike', search))
        employees = self.search(domain, order='id')
        result = []
        for i, emp in enumerate(employees):
            initials = ''.join(w[0].upper() for w in emp.name.split()[:2]) if emp.name else '?'
            color = AVATAR_COLORS[emp.id % len(AVATAR_COLORS)]
            result.append({
                'id': emp.id,
                'seq': i + 1,
                'name': emp.name,
                'initials': initials,
                'avatar_color': color,
                'payment_mode': emp.kredily_payment_mode or '',
                'bank_name': emp.kredily_bank_name or '',
                'city': emp.kredily_city or '',
                'branch_name': emp.kredily_branch_name or '',
                'ifsc_code': emp.kredily_ifsc_code or '',
                'account_number': emp.kredily_account_number or '',
            })
        return result

    def update_payout_employee(self, emp_id, vals):
        emp = self.browse(int(emp_id))
        if not emp.exists():
            return {'success': False, 'error': 'Not found'}
        write_vals = {}
        field_map = {
            'payment_mode': 'kredily_payment_mode',
            'account_holder_name': 'kredily_bank_account_holder_name',
            'effective_date': 'kredily_bank_effective_date',
            'bank_name': 'kredily_bank_name',
            'city': 'kredily_city',
            'branch_name': 'kredily_branch_name',
            'ifsc_code': 'kredily_ifsc_code',
            'account_number': 'kredily_account_number',
        }
        for k, v in vals.items():
            if k in field_map:
                write_vals[field_map[k]] = v or False
        emp.write(write_vals)
        return {'success': True}

    def import_payout_rows(self, rows):
        """Bulk bank-detail update: Employee ID, Payment Mode, Account Holder, Bank Name,
        City, Branch, IFSC, Account Number."""
        import re
        columns = {
            'payment mode': 'payment_mode', 'account holder': 'account_holder_name',
            "account holder's name": 'account_holder_name', 'bank name': 'bank_name', 'city': 'city',
            'branch': 'branch_name', 'branch name': 'branch_name', 'ifsc': 'ifsc_code',
            'ifsc code': 'ifsc_code', 'account number': 'account_number', 'account no': 'account_number',
        }
        updated, errors = 0, []
        for i, row in enumerate(rows, start=2):
            emp = self._match_employee(row)
            if not emp:
                errors.append('Row %d: employee "%s" not found' % (i, row.get('employee id') or row.get('name') or ''))
                continue
            vals = {columns[k]: (v or '').strip() for k, v in row.items() if k in columns and (v or '').strip()}
            ifsc = vals.get('ifsc_code', '').upper()
            if ifsc and not re.match(r'^[A-Z]{4}0[A-Z0-9]{6}$', ifsc):
                errors.append('Row %d: invalid IFSC "%s"' % (i, ifsc))
                continue
            if ifsc:
                vals['ifsc_code'] = ifsc
            acct = vals.get('account_number', '')
            if acct and not re.match(r'^\d{6,18}$', acct):
                errors.append('Row %d: account number must be 6-18 digits' % i)
                continue
            if vals:
                self.update_payout_employee(emp.id, vals)
                updated += 1
        return {'updated': updated, 'errors': errors}
