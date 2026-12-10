import calendar
from datetime import date

from odoo import models, fields, api


class KredilyArrear(models.Model):
    """Arrears owed to an employee for a payroll cycle.

    Two kinds:
      * lop_reversal    - LOP days of an earlier month that were reversed, paid back pro-rata.
      * salary_revision - back-pay for the months a revised CTC was effective but not yet paid.
    """
    _name = 'kredily.arrear'
    _description = 'Kredily Payroll Arrear'
    _order = 'id asc'

    entry_id = fields.Char(string='ID', readonly=True)
    payroll_id = fields.Many2one('kredily.payroll', ondelete='cascade', required=True)
    employee_id = fields.Many2one('hr.employee', ondelete='set null')
    employee_name = fields.Char(string='Employee Name', required=True)
    arrear_type = fields.Selection([
        ('lop_reversal', 'LOP Reversal'),
        ('salary_revision', 'Salary Revision'),
    ], required=True, default='lop_reversal')
    # LOP reversal
    lop_month = fields.Char(string='LOP Month')
    days_reversed = fields.Float(string='Days Reversed')
    # Salary revision
    effective_from = fields.Char(string='Effective From')
    old_ctc = fields.Float(string='Old CTC')
    new_ctc = fields.Float(string='New CTC')
    months = fields.Integer(string='Months')
    amount = fields.Float(string='Arrear Amount')

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for rec in records:
            if not rec.entry_id:
                rec.entry_id = f'AT{rec.employee_id.id}' if rec.employee_id else f'AT{rec.id}'
        return records

    def _to_dict(self):
        return {
            'id': self.id,
            'entry_id': self.employee_id._payroll_id(self.entry_id),
            'emp_code': self.employee_id._payroll_id(self.entry_id),
            'employee_name': self.employee_name,
            'arrear_type': self.arrear_type,
            'lop_month': self.lop_month or '',
            'days_reversed': self.days_reversed,
            'effective_from': self.effective_from or '',
            'old_ctc': self.old_ctc,
            'new_ctc': self.new_ctc,
            'months': self.months,
            'amount': self.amount,
        }

    # ── public API ─────────────────────────────────────────────
    @api.model
    def get_list(self, payroll_id, arrear_type):
        recs = self.search([('payroll_id', '=', payroll_id), ('arrear_type', '=', arrear_type)])
        return {'rows': [r._to_dict() for r in recs], 'total': len(recs)}

    @api.model
    def _parse_month(self, text):
        """'2026-09' (from <input type=month>) -> (2026, 9); returns None when invalid."""
        try:
            y, m = str(text).split('-')[:2]
            y, m = int(y), int(m)
            return (y, m) if 1 <= m <= 12 else None
        except (ValueError, AttributeError):
            return None

    @api.model
    def create_arrear(self, payroll_id, vals):
        payroll = self.env['kredily.payroll'].browse(payroll_id)
        if not payroll.exists():
            return {'error': 'Payroll cycle not found.'}
        arrear_type = vals.get('arrear_type')
        if arrear_type not in ('lop_reversal', 'salary_revision'):
            return {'error': 'Invalid arrear type.'}

        employee = self.env['hr.employee']
        if vals.get('employee_id'):
            employee = employee.browse(int(vals['employee_id']))
        elif vals.get('employee_name'):
            employee = employee.search([('name', '=ilike', vals['employee_name'].strip())], limit=1)
        if not employee.exists() or not employee.active:
            return {'error': 'Select an employee from the list.'}

        data = {
            'payroll_id': payroll_id,
            'employee_id': employee.id,
            'employee_name': employee.name,
            'arrear_type': arrear_type,
        }

        if arrear_type == 'lop_reversal':
            ym = self._parse_month(vals.get('lop_month'))
            days = float(vals.get('days_reversed') or 0)
            if not ym:
                return {'error': 'Choose the LOP month.'}
            if days <= 0:
                return {'error': 'Days reversed must be greater than zero.'}
            days_in_month = calendar.monthrange(ym[0], ym[1])[1]
            if days > days_in_month:
                return {'error': 'Days reversed cannot exceed the days in that month (%d).' % days_in_month}
            contract = self.env['hr.contract'].search([
                ('employee_id', '=', employee.id), ('state', 'not in', ['cancel'])],
                order='date_start desc', limit=1)
            wage = float(contract.wage) if contract else 0.0
            if not wage:
                return {'error': 'No salary (contract wage) found for this employee.'}
            data.update({
                'lop_month': date(ym[0], ym[1], 1).strftime('%B %Y'),
                'days_reversed': days,
                'amount': round(wage / days_in_month * days, 2),
            })
        else:
            ym = self._parse_month(vals.get('effective_from'))
            old_ctc = float(vals.get('old_ctc') or 0)
            new_ctc = float(vals.get('new_ctc') or 0)
            months = int(vals.get('months') or 0)
            if not ym:
                return {'error': 'Choose the month the revision is effective from.'}
            if new_ctc <= old_ctc:
                return {'error': 'New CTC must be higher than old CTC.'}
            if months <= 0:
                return {'error': 'Number of months must be greater than zero.'}
            data.update({
                'effective_from': date(ym[0], ym[1], 1).strftime('%B %Y'),
                'old_ctc': old_ctc,
                'new_ctc': new_ctc,
                'months': months,
                'amount': round((new_ctc - old_ctc) / 12.0 * months, 2),
            })

        return {'row': self.create(data)._to_dict()}

    @api.model
    def delete_arrear(self, record_id):
        rec = self.browse(record_id)
        if rec.exists():
            rec.unlink()
            return True
        return False
