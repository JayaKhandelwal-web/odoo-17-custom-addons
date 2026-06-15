import io
from odoo import http
from odoo.http import request


class KredilyController(http.Controller):

    @http.route('/kredily/dashboard/data', type='json', auth='user')
    def dashboard_data(self, period_start=None):
        return request.env['kredily.payroll'].get_dashboard_data(period_start)

    # ── Adhoc ──────────────────────────────────────────────────
    @http.route('/kredily/adhoc/list', type='json', auth='user')
    def adhoc_list(self, payroll_id):
        return request.env['kredily.adhoc'].get_adhoc_list(payroll_id)

    @http.route('/kredily/adhoc/create', type='json', auth='user')
    def adhoc_create(self, vals):
        return request.env['kredily.adhoc'].create_adhoc(vals)

    @http.route('/kredily/adhoc/update', type='json', auth='user')
    def adhoc_update(self, record_id, vals):
        return request.env['kredily.adhoc'].update_adhoc(record_id, vals)

    @http.route('/kredily/adhoc/delete', type='json', auth='user')
    def adhoc_delete(self, record_id):
        return request.env['kredily.adhoc'].delete_adhoc(record_id)

    @http.route('/kredily/adhoc/copy_from_previous', type='json', auth='user')
    def adhoc_copy_from_previous(self, payroll_id):
        return request.env['kredily.adhoc'].copy_from_previous_month(payroll_id)

    @http.route('/kredily/variable/list', type='json', auth='user')
    def variable_list(self, payroll_id):
        return []

    # ── Attendance / Leave / Overtime ──────────────────────────
    @http.route('/kredily/attendance/list', type='json', auth='user')
    def attendance_list(self, payroll_id, page=1, per_page=50, search=''):
        return request.env['kredily.attendance.entry'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/attendance/update', type='json', auth='user')
    def attendance_update(self, record_id, total_lop):
        return request.env['kredily.attendance.entry'].update_entry(record_id, total_lop)

    @http.route('/kredily/leave/list', type='json', auth='user')
    def leave_list(self, payroll_id, page=1, per_page=50, search=''):
        return request.env['kredily.leave.entry'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/overtime/list', type='json', auth='user')
    def overtime_list(self, payroll_id, page=1, per_page=50, search=''):
        return request.env['kredily.overtime.entry'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/overtime/update', type='json', auth='user')
    def overtime_update(self, record_id, overtime_pay):
        return request.env['kredily.overtime.entry'].update_entry(record_id, overtime_pay)

    # ── Pay Register ───────────────────────────────────────────
    @http.route('/kredily/pay_register/list', type='json', auth='user')
    def pay_register_list(self, payroll_id, page=1, per_page=100, search='', status_filter=''):
        return request.env['kredily.pay.register'].get_list(
            payroll_id, page=page, per_page=per_page, search=search, status_filter=status_filter)

    @http.route('/kredily/pay_register/update_lop', type='json', auth='user')
    def pay_register_update_lop(self, record_id, lop):
        return request.env['kredily.pay.register'].update_lop(record_id, lop)

    @http.route('/kredily/pay_register/run', type='json', auth='user')
    def pay_register_run(self, payroll_id):
        return request.env['kredily.pay.register'].run_payroll(payroll_id)

    @http.route('/kredily/pay_register/revert', type='json', auth='user')
    def pay_register_revert(self, payroll_id):
        return request.env['kredily.pay.register'].revert_payroll(payroll_id)

    # ── Payout ─────────────────────────────────────────────────
    @http.route('/kredily/payout/list', type='json', auth='user')
    def payout_list(self, payroll_id, page=1, per_page=20, search=''):
        return request.env['kredily.pay.register'].get_payout_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/leave', type='json', auth='user')
    def leave_data(self, **kwargs):
        return {}

    # ── Salary Revision ────────────────────────────────────────
    @http.route('/kredily/salary_revision/list', type='json', auth='user')
    def salary_revision_list(self, payroll_id, page=1, per_page=20, search=''):
        return request.env['kredily.salary.revision'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    # ── Tax Override ───────────────────────────────────────────
    @http.route('/kredily/tax_override/list', type='json', auth='user')
    def tax_override_list(self, payroll_id, tab='income_tax', page=1, per_page=20, search=''):
        return request.env['kredily.tax.override'].get_list(
            payroll_id, tab=tab, page=page, per_page=per_page, search=search)

    @http.route('/kredily/tax_override/update', type='json', auth='user')
    def tax_override_update(self, record_id, amount, amount_ytd):
        return request.env['kredily.tax.override'].update_entry(record_id, amount, amount_ytd)

    @http.route('/kredily/tax_override/delete', type='json', auth='user')
    def tax_override_delete(self, record_id):
        return request.env['kredily.tax.override'].delete_entry(record_id)

    @http.route('/kredily/tax_override/copy_from_previous', type='json', auth='user')
    def tax_override_copy(self, payroll_id, tab='income_tax'):
        return request.env['kredily.tax.override'].copy_from_previous(payroll_id, tab)

    # ── Wage Based Inputs ──────────────────────────────────────
    @http.route('/kredily/wage_input/list', type='json', auth='user')
    def wage_input_list(self, payroll_id, tab='hourly_wage', page=1, per_page=20, search=''):
        return request.env['kredily.wage.input'].get_list(
            payroll_id, tab=tab, page=page, per_page=per_page, search=search)

    @http.route('/kredily/wage_input/update', type='json', auth='user')
    def wage_input_update(self, record_id, wage_amount, hours_or_days, overtime_amount, overtime_hours):
        return request.env['kredily.wage.input'].update_entry(
            record_id, wage_amount, hours_or_days, overtime_amount, overtime_hours)

    @http.route('/kredily/wage_input/delete', type='json', auth='user')
    def wage_input_delete(self, record_id):
        return request.env['kredily.wage.input'].delete_entry(record_id)

    @http.route('/kredily/wage_input/copy_from_previous', type='json', auth='user')
    def wage_input_copy(self, payroll_id, tab='hourly_wage'):
        return request.env['kredily.wage.input'].copy_from_previous(payroll_id, tab)

    # ── Salary On Hold ─────────────────────────────────────────
    @http.route('/kredily/salary_hold/list', type='json', auth='user')
    def salary_hold_list(self, payroll_id, page=1, per_page=20, search=''):
        return request.env['kredily.salary.hold'].get_list(
            payroll_id, page=page, per_page=per_page, search=search)

    @http.route('/kredily/salary_hold/create', type='json', auth='user')
    def salary_hold_create(self, payroll_id, employee_id, employee_name, pay_action, start_period=''):
        return request.env['kredily.salary.hold'].create_entry(
            payroll_id, employee_id, employee_name, pay_action, start_period)

    @http.route('/kredily/salary_hold/delete', type='json', auth='user')
    def salary_hold_delete(self, record_id):
        return request.env['kredily.salary.hold'].delete_entry(record_id)

    @http.route('/kredily/salary_hold/update', type='json', auth='user')
    def salary_hold_update(self, record_id, pay_action):
        return request.env['kredily.salary.hold'].update_pay_action(record_id, pay_action)

    # ── Employee Search (autocomplete) ─────────────────────────
    @http.route('/kredily/employees/search', type='json', auth='user')
    def employees_search(self, query='', limit=15):
        domain = [('name', 'ilike', query)] if query else []
        employees = request.env['hr.employee'].search(domain, limit=limit, order='name asc')
        return [{'id': e.id, 'name': e.name} for e in employees]

    # ── Adhoc Component Settings ───────────────────────────────

    @http.route('/kredily/adhoc_comp/list', type='json', auth='user')
    def adhoc_comp_list(self):
        return request.env['hr.salary.rule'].get_adhoc_comp_list()

    @http.route('/kredily/adhoc_comp/create', type='json', auth='user')
    def adhoc_comp_create(self, vals):
        return request.env['hr.salary.rule'].create_adhoc_comp(vals)

    @http.route('/kredily/adhoc_comp/update', type='json', auth='user')
    def adhoc_comp_update(self, rule_id, vals):
        return request.env['hr.salary.rule'].update_adhoc_comp(rule_id, vals)

    @http.route('/kredily/adhoc_comp/delete', type='json', auth='user')
    def adhoc_comp_delete(self, rule_id):
        return request.env['hr.salary.rule'].delete_adhoc_comp(rule_id)

    # ── Variable Component Settings ────────────────────────────

    @http.route('/kredily/variable_comp/list', type='json', auth='user')
    def variable_comp_list(self, search=''):
        return request.env['hr.salary.rule'].get_variable_list(search=search)

    @http.route('/kredily/variable_comp/create', type='json', auth='user')
    def variable_comp_create(self, vals):
        return request.env['hr.salary.rule'].create_variable(vals)

    @http.route('/kredily/variable_comp/update', type='json', auth='user')
    def variable_comp_update(self, rule_id, vals):
        return request.env['hr.salary.rule'].update_variable(rule_id, vals)

    @http.route('/kredily/variable_comp/delete', type='json', auth='user')
    def variable_comp_delete(self, rule_id):
        return request.env['hr.salary.rule'].delete_variable(rule_id)

    @http.route('/kredily/variable_comp/toggle', type='json', auth='user')
    def variable_comp_toggle(self, rule_id):
        return request.env['hr.salary.rule'].toggle_variable(rule_id)

    # ── Component Settings ─────────────────────────────────────

    @http.route('/kredily/component/list', type='json', auth='user')
    def component_list(self, search=''):
        return request.env['hr.salary.rule'].get_recurring_list(search=search)

    @http.route('/kredily/component/create', type='json', auth='user')
    def component_create(self, vals):
        return request.env['hr.salary.rule'].create_recurring(vals)

    @http.route('/kredily/component/update', type='json', auth='user')
    def component_update(self, rule_id, vals):
        return request.env['hr.salary.rule'].update_recurring(rule_id, vals)

    @http.route('/kredily/component/delete', type='json', auth='user')
    def component_delete(self, rule_id):
        return request.env['hr.salary.rule'].delete_recurring(rule_id)

    @http.route('/kredily/component/toggle', type='json', auth='user')
    def component_toggle(self, rule_id):
        return request.env['hr.salary.rule'].toggle_recurring(rule_id)

    # ── Payout Settings ────────────────────────────────────────

    @http.route('/kredily/payout_settings/employees', type='json', auth='user')
    def payout_settings_employees(self, search=''):
        return request.env['hr.employee'].get_payout_employee_list(search=search)

    @http.route('/kredily/payout_settings/update', type='json', auth='user')
    def payout_settings_update(self, emp_id, vals):
        return request.env['hr.employee'].update_payout_employee(emp_id, vals)

    # ── Assign Structure ───────────────────────────────────────
    @http.route('/kredily/assign_structure/list', type='json', auth='user')
    def assign_structure_list(self, page=1, per_page=100, search='', annual=True):
        import math
        env = request.env
        domain = [('active', '=', True)]
        if search:
            domain.append(('name', 'ilike', search))
        total = env['hr.employee'].search_count(domain)
        offset = (max(1, int(page)) - 1) * int(per_page)
        employees = env['hr.employee'].search(
            domain, limit=int(per_page), offset=offset, order='name asc')

        COLORS = [
            '#e53935', '#8e24aa', '#1565c0', '#00897b', '#2e7d32',
            '#f4511e', '#6d4c41', '#546e7a', '#d81b60', '#039be5',
        ]
        STRUCT_COLORS = ['#1565c0', '#00897b', '#7b1fa2', '#e65100', '#2e7d32']

        rows = []
        for emp in employees:
            contract = env['hr.contract'].search(
                [('employee_id', '=', emp.id), ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)

            monthly = float(contract.wage) if contract and contract.wage else 0.0
            ctc = round(monthly * 12) if annual else round(monthly)

            struct = None
            if contract:
                for fname in ('struct_id', 'structure_type_id'):
                    try:
                        s = getattr(contract, fname, None)
                        if s and s.id:
                            struct = s
                            break
                    except Exception:
                        pass

            struct_name = struct.name if struct else 'Sample Salary Structure'
            struct_color = STRUCT_COLORS[struct.id % len(STRUCT_COLORS)] if struct else '#1565c0'

            basic = round(ctc * 0.40) if ctc else 0
            hra = round(ctc * 0.10) if ctc else 0
            special = round(ctc * 0.175) if ctc else 0
            pf_emp = round(min(basic, 180000) * 0.12) if basic else None
            esi_emp = round(ctc * 0.0325) if (ctc and monthly <= 21000) else None

            parts = emp.name.strip().split()
            initials = (parts[0][0] + (parts[-1][0] if len(parts) > 1 else '')).upper()

            entry_id = (getattr(emp, 'employee_number', None)
                        or getattr(emp, 'barcode', None)
                        or 'AT{}'.format(emp.id))

            rows.append({
                'id': emp.id,
                'entry_id': entry_id,
                'name': emp.name,
                'avatar': initials,
                'avatar_color': COLORS[emp.id % len(COLORS)],
                'location': (emp.work_location_id.name
                             if getattr(emp, 'work_location_id', None)
                             and emp.work_location_id else ''),
                'designation': (emp.job_id.name
                                if getattr(emp, 'job_id', None) and emp.job_id else ''),
                'structure_id': struct.id if struct else False,
                'structure_name': struct_name,
                'structure_initial': struct_name[0].upper() if struct_name else 'S',
                'structure_color': struct_color,
                'ctc': ctc,
                'overtime': 0,
                'basic': basic,
                'gross': None,
                'hra': hra,
                'travel': None,
                'medical': None,
                'esi_employer': esi_emp,
                'pf_employer': pf_emp,
                'special': special,
            })

        pages = max(1, math.ceil(total / int(per_page))) if per_page else 1
        return {'rows': rows, 'total': total, 'page': int(page), 'pages': pages}

    @http.route('/kredily/assign_structure/structures', type='json', auth='user')
    def assign_structure_structures(self):
        try:
            structs = request.env['hr.payroll.structure'].search([], order='name asc')
            return [{'id': s.id, 'name': s.name} for s in structs]
        except Exception:
            return []

    @http.route('/kredily/assign_structure/update', type='json', auth='user')
    def assign_structure_update(self, employee_id, wage=None, effective_date=None):
        try:
            contract = request.env['hr.contract'].search(
                [('employee_id', '=', int(employee_id)),
                 ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)
            if contract and wage is not None:
                contract.write({'wage': float(wage)})
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    @http.route('/kredily/assign_structure/unassign', type='json', auth='user')
    def assign_structure_unassign(self, employee_id):
        try:
            contract = request.env['hr.contract'].search(
                [('employee_id', '=', int(employee_id)),
                 ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)
            if contract:
                contract.write({'struct_id': False})
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    @http.route('/kredily/assign_structure/assign', type='json', auth='user')
    def assign_structure_assign(self, employee_ids, structure_id, effective_date=None):
        try:
            for emp_id in employee_ids:
                contract = request.env['hr.contract'].search(
                    [('employee_id', '=', int(emp_id)),
                     ('state', 'not in', ['cancel'])],
                    order='date_start desc', limit=1)
                if not contract:
                    continue
                vals = {}
                try:
                    if request.env['hr.payroll.structure'].browse(int(structure_id)).exists():
                        vals['struct_id'] = int(structure_id)
                except Exception:
                    pass
                if vals:
                    contract.write(vals)
            return {'success': True}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    # ── Audit History Download ─────────────────────────────────
    @http.route('/kredily/audit/download', type='http', auth='user', methods=['GET'], csrf=False)
    def audit_download(self, request_type='Calculate Monthly Salary.', actioned_by='', schedule_on='', **kwargs):
        try:
            import xlsxwriter
        except ImportError:
            return request.make_response('xlsxwriter not available', status=500)

        output = io.BytesIO()
        workbook = xlsxwriter.Workbook(output, {'in_memory': True})
        worksheet = workbook.add_worksheet('Sheet')

        # Column widths to match screenshot
        worksheet.set_column(0, 0, 14)
        worksheet.set_column(1, 1, 18)
        worksheet.set_column(2, 2, 28)
        worksheet.set_column(3, 3, 12)
        worksheet.set_column(4, 4, 38)

        # Row height
        worksheet.set_row(0, 30)
        worksheet.set_row(1, 20)

        # Blue header format (matching screenshot)
        hdr = workbook.add_format({
            'bold': True,
            'bg_color': '#00B0F0',
            'font_color': '#000000',
            'align': 'center',
            'valign': 'vcenter',
            'border': 1,
            'font_size': 11,
        })
        # Data cell format
        cell = workbook.add_format({
            'align': 'center',
            'valign': 'vcenter',
            'border': 1,
            'font_size': 11,
        })

        # Headers
        for col, h in enumerate(['Employee ID', 'Employee Name', 'Request Type', 'Status', 'Details']):
            worksheet.write(0, col, h, hdr)

        # Details text per request type
        details_map = {
            'Calculate Monthly Salary.': 'Monthly Salary is being calculated.',
            'Employee Update': 'Employee records have been updated.',
        }
        details = details_map.get(request_type, request_type + ' processed successfully.')

        worksheet.write(1, 0, '-', cell)
        worksheet.write(1, 1, '-', cell)
        worksheet.write(1, 2, request_type, cell)
        worksheet.write(1, 3, 'Success', cell)
        worksheet.write(1, 4, details, cell)

        workbook.close()
        output.seek(0)

        safe_name = request_type.lower().replace(' ', '_').rstrip('.')
        filename = f'{safe_name}_result.xlsx'

        return request.make_response(
            output.read(),
            headers=[
                ('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
                ('Content-Disposition', f'attachment; filename="{filename}"'),
            ]
        )


    # ── Challan Export ─────────────────────────────────────────
    @http.route('/kredily/challan/export', type='http', auth='user', methods=['GET'], csrf=False)
    def challan_export(self, quarter='q4', financial_year='2026-2027', **kwargs):
        import xlsxwriter
        output = io.BytesIO()
        workbook = xlsxwriter.Workbook(output, {'in_memory': True})
        worksheet = workbook.add_worksheet('Sheet')

        headers = [
            'Payroll Month', 'Challan Serial No.', 'Total Challan Amount',
            'TDS', 'Health and Education Cess', 'Surcharge', 'Interest',
            'Others', 'Late Fee', 'BSR Code', 'Voucher Date',
            'Bank Name', 'Cheque No.', 'Payment Date', 'Bank Challan No.',
            'Minor Head of Challan',
        ]

        hdr_fmt = workbook.add_format({
            'bold': True, 'bg_color': '#00B0F0', 'font_color': '#000000',
            'align': 'center', 'valign': 'vcenter', 'border': 1, 'font_size': 10,
        })

        worksheet.set_row(0, 22)
        for col, h in enumerate(headers):
            worksheet.set_column(col, col, max(len(h) + 4, 16))
            worksheet.write(0, col, h, hdr_fmt)

        workbook.close()
        output.seek(0)

        q_num = quarter.replace('q', '')
        filename = f'challan_quarter_{q_num}.xlsx'
        return request.make_response(output.read(), headers=[
            ('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            ('Content-Disposition', f'attachment; filename="{filename}"'),
        ])
