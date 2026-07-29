from odoo import models, fields, api
import calendar

LEAVE_TYPES = ['Casual Leave', 'Sick Leave', 'Earned Leave', 'Comp Off', 'LOP']

_COLORS = [
    '#4f46e5', '#16a34a', '#dc2626', '#2563eb', '#0891b2',
    '#7c3aed', '#d97706', '#059669', '#db2777', '#ea580c',
]


def _initials(name):
    parts = (name or '').split()
    return ''.join(p[0].upper() for p in parts[:2]) if parts else '??'


def _make_absent_dates(month_name, days_list):
    if not days_list:
        return ''
    return f"{month_name} - {', '.join(str(d) for d in days_list)}"


class KredilyAttendanceEntry(models.Model):
    _name = 'kredily.attendance.entry'
    _description = 'Kredily Attendance Entry'
    _order = 'id asc'

    entry_id = fields.Char(string='ID', readonly=True)
    payroll_id = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id = fields.Many2one('hr.employee', ondelete='set null')
    employee_name = fields.Char(string='Employee Name', required=True)
    absent_dates = fields.Char(string='Absent Dates')
    absent_days = fields.Integer(string='Absent Days', default=0)
    penalty_deduction = fields.Float(string='Penalty Deduction', default=0.0)
    total_lop = fields.Integer(string='Total LOP', default=0)

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if not rec.entry_id:
                rec.entry_id = f"AT{rec.employee_id.id}" if rec.employee_id else f"AT{rec.id}"
        return records

    def _to_dict(self):
        return {
            'id': self.id,
            'entry_id': self.entry_id,
            'emp_code': self.employee_id.kredily_employee_code if self.employee_id else '',
            'emp_id': self.employee_id.id if self.employee_id else None,
            'employee_name': self.employee_name,
            'absent_dates': self.absent_dates or '',
            'absent_days': self.absent_days,
            'penalty_deduction': self.penalty_deduction,
            'total_lop': self.total_lop,
        }

    @api.model
    def get_list(self, payroll_id, page=1, per_page=50, search=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1}
        self._seed_data(payroll)
        domain = [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]
        if search:
            domain += [('employee_name', 'ilike', search)]
        total = self.search_count(domain)
        offset = (page - 1) * per_page
        records = self.search(domain, offset=offset, limit=per_page)
        pages = max(1, -(-total // per_page))
        return {'rows': [r._to_dict() for r in records], 'total': total, 'page': page, 'pages': pages}

    @api.model
    def update_entry(self, record_id, total_lop):
        record = self.browse(record_id)
        if record.exists():
            record.write({'total_lop': total_lop})
            return record._to_dict()
        return False

    def _seed_data(self, payroll):
        existing_emp_ids = self.search([('payroll_id', '=', payroll.id)]).mapped('employee_id').ids
        employees = self.env['hr.employee'].search([('id', 'not in', existing_emp_ids)], order='id asc')
        if not employees:
            return
        ps = payroll.period_start
        month_name = ps.strftime('%B')[:3] if ps else 'Jan'
        last_day = calendar.monthrange(ps.year, ps.month)[1] if ps else 31
        all_days = list(range(1, last_day + 1))
        sundays = [d for d in all_days if ps.replace(day=d).weekday() == 6] if ps else []
        weekdays = [d for d in all_days if d not in sundays]
        for idx, emp in enumerate(employees):
            self.create({
                'payroll_id': payroll.id,
                'employee_id': emp.id,
                'entry_id': f'AT{emp.id}',
                'employee_name': emp.name or '',
                'absent_dates': '',
                'absent_days': 0,
                'penalty_deduction': 0.0,
                'total_lop': 0,
            })


class KredilyLeaveEntry(models.Model):
    _name = 'kredily.leave.entry'
    _description = 'Kredily Leave Entry'
    _order = 'id asc'

    entry_id = fields.Char(string='ID', readonly=True)
    payroll_id = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id = fields.Many2one('hr.employee', ondelete='set null')
    employee_name = fields.Char(string='Employee Name', required=True)
    date = fields.Char(string='Date')
    total_days = fields.Integer(string='Total Days', default=0)
    leave_type = fields.Char(string='Leave Type')

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if not rec.entry_id:
                rec.entry_id = f"AT{rec.employee_id.id}" if rec.employee_id else f"AT{rec.id}"
        return records

    def _to_dict(self):
        return {
            'id': self.id,
            'entry_id': self.entry_id,
            'emp_code': self.employee_id.kredily_employee_code if self.employee_id else '',
            'emp_id': self.employee_id.id if self.employee_id else None,
            'employee_name': self.employee_name,
            'date': self.date or '',
            'total_days': self.total_days,
            'leave_type': self.leave_type or '',
        }

    @api.model
    def get_list(self, payroll_id, page=1, per_page=50, search=''):
        domain = [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]
        if search:
            domain += [('employee_name', 'ilike', search)]
        total = self.search_count(domain)
        offset = (page - 1) * per_page
        records = self.search(domain, offset=offset, limit=per_page)
        pages = max(1, -(-total // per_page)) if total else 0
        return {
            'rows': [r._to_dict() for r in records],
            'total': total,
            'page': page if total else 0,
            'pages': pages if total else 0,
        }


class KredilyOvertimeEntry(models.Model):
    _name = 'kredily.overtime.entry'
    _description = 'Kredily Overtime Entry'
    _order = 'id asc'

    entry_id = fields.Char(string='ID', readonly=True)
    payroll_id = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id = fields.Many2one('hr.employee', ondelete='set null')
    employee_name = fields.Char(string='Employee Name', required=True)
    overtime_pay = fields.Float(string='Overtime Pay', default=0.0)
    overtime_hours = fields.Float(string='Overtime Hours', default=0.0)
    overtime_rate = fields.Integer(string='Overtime Rate', default=0)

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if not rec.entry_id:
                rec.entry_id = f"AT{rec.employee_id.id}" if rec.employee_id else f"AT{rec.id}"
        return records

    def _to_dict(self):
        return {
            'id': self.id,
            'entry_id': self.entry_id,
            'emp_code': self.employee_id.kredily_employee_code if self.employee_id else '',
            'emp_id': self.employee_id.id if self.employee_id else None,
            'employee_name': self.employee_name,
            'overtime_pay': round(self.overtime_pay, 2),
            'overtime_hours': round(self.overtime_hours, 1),
            'overtime_rate': self.overtime_rate,
        }

    @api.model
    def get_list(self, payroll_id, page=1, per_page=50, search=''):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'rows': [], 'total': 0, 'page': 1, 'pages': 1}
        self._seed_data(payroll)
        domain = [('payroll_id', '=', payroll_id), ('employee_id.active', '=', True)]
        if search:
            domain += [('employee_name', 'ilike', search)]
        total = self.search_count(domain)
        offset = (page - 1) * per_page
        records = self.search(domain, offset=offset, limit=per_page)
        pages = max(1, -(-total // per_page))
        return {'rows': [r._to_dict() for r in records], 'total': total, 'page': page, 'pages': pages}

    @api.model
    def update_entry(self, record_id, overtime_pay):
        record = self.browse(record_id)
        if record.exists():
            record.write({'overtime_pay': overtime_pay})
            return record._to_dict()
        return False

    def _seed_data(self, payroll):
        existing_emp_ids = self.search([('payroll_id', '=', payroll.id)]).mapped('employee_id').ids
        employees = self.env['hr.employee'].search([('id', 'not in', existing_emp_ids)], order='id asc')
        for emp in employees:
            self.create({
                'payroll_id': payroll.id,
                'employee_id': emp.id,
                'entry_id': f'AT{emp.id}',
                'employee_name': emp.name or '',
                'overtime_pay': 0.0,
                'overtime_hours': 0.0,
                'overtime_rate': 0,
            })
