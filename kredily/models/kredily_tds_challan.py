import datetime

from odoo import api, fields, models
from odoo.exceptions import UserError

MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
               'August', 'September', 'October', 'November', 'December']
# Indian financial year: Apr-Jun = Q1 ... Jan-Mar = Q4
QUARTERS = [('q1', 'Q1', (4, 5, 6)), ('q2', 'Q2', (7, 8, 9)),
            ('q3', 'Q3', (10, 11, 12)), ('q4', 'Q4', (1, 2, 3))]


def fy_start_year(fy):
    try:
        return int(str(fy).split('-')[0])
    except ValueError:
        raise UserError('Invalid financial year.')


def quarter_months(fy, quarter_id):
    """[(year, month)] for a quarter of the financial year '2026-2027'."""
    start = fy_start_year(fy)
    for qid, _label, months in QUARTERS:
        if qid == quarter_id:
            return [(start if m >= 4 else start + 1, m) for m in months]
    raise UserError('Invalid quarter.')


class KredilyTdsChallan(models.Model):
    """A TDS challan paid to the government for one payroll month; the F24Q
    Overview compares it with the tax actually deducted in payroll."""
    _name = 'kredily.tds.challan'
    _description = 'Kredily TDS Challan'
    _order = 'year desc, month desc, id desc'

    year = fields.Integer(required=True, index=True)
    month = fields.Integer(required=True, index=True)
    minor_head = fields.Char(default='TDS payable by taxpayer')
    serial_no = fields.Char()
    total_amount = fields.Float()
    payment_date = fields.Date()
    cheque_no = fields.Char()
    bank_name = fields.Char()
    income_tax = fields.Float()
    surcharge = fields.Float()
    education_cess = fields.Float()
    interest = fields.Float()
    penalty = fields.Float()
    others = fields.Float()
    bsr_code = fields.Char()
    voucher_date = fields.Date()
    bank_challan_no = fields.Char()

    @api.model
    def _parse_month(self, label):
        """'April 2026' -> (2026, 4)"""
        try:
            name, year = (label or '').split()
            return int(year), MONTH_NAMES.index(name) + 1
        except (ValueError, TypeError):
            raise UserError('Pick a valid payroll month.')

    @api.model
    def add_challan(self, vals):
        year, month = self._parse_month(vals.get('payrollMonth'))

        def num(key):
            try:
                return float(vals.get(key) or 0)
            except (TypeError, ValueError):
                raise UserError('Amounts must be numbers.')

        parts = {k: num(k) for k in ('incomeTax', 'surcharge', 'educationCess', 'interest', 'penalty', 'others')}
        total = num('totalAmount') or sum(parts.values())
        if total <= 0:
            raise UserError('Enter the challan amount.')
        rec = self.sudo().create({
            'year': year, 'month': month, 'minor_head': vals.get('minorHeadCode') or '',
            'serial_no': vals.get('serialNo') or '', 'total_amount': total,
            'payment_date': vals.get('paymentDate') or False, 'cheque_no': vals.get('chequeNo') or '',
            'bank_name': vals.get('bankName') or '', 'income_tax': parts['incomeTax'],
            'surcharge': parts['surcharge'], 'education_cess': parts['educationCess'],
            'interest': parts['interest'], 'penalty': parts['penalty'], 'others': parts['others'],
            'bsr_code': vals.get('bsrCode') or '', 'voucher_date': vals.get('voucherDate') or False,
            'bank_challan_no': vals.get('bankChallanNo') or '',
        })
        return rec.id

    @api.model
    def delete_challan(self, challan_id):
        self.sudo().browse(challan_id).unlink()
        return True

    @api.model
    def _tax_by_month(self, fy):
        """{(year, month): (tax deducted, employees with tax, employees total)}"""
        Reg = self.env['kredily.pay.register']
        start = fy_start_year(fy)
        out = {}
        payrolls = self.env['kredily.payroll'].search([
            ('period_start', '>=', datetime.date(start, 4, 1)),
            ('period_start', '<=', datetime.date(start + 1, 3, 31))])
        for p in payrolls:
            rows = Reg._completed_rows(p.ids)
            key = (p.period_start.year, p.period_start.month)
            prev = out.get(key, (0.0, 0, 0))
            out[key] = (prev[0] + sum(rows.mapped('income_tax')),
                        prev[1] + len(rows.filtered(lambda r: r.income_tax > 0)),
                        prev[2] + len(rows))
        return out

    @api.model
    def overview(self, fy):
        tax = self._tax_by_month(fy)
        start = fy_start_year(fy)
        challans = self.search([('year', '>=', start), ('year', '<=', start + 1)])
        quarters = []
        for qid, qlabel, _m in QUARTERS:
            months = quarter_months(fy, qid)
            first, last = months[0], months[-1]
            rows = []
            for (y, m) in months:
                deducted, with_tax, total = tax.get((y, m), (0.0, 0, 0))
                cs = challans.filtered(lambda c: c.year == y and c.month == m)
                paid = sum(cs.mapped('total_amount'))
                label = '%s %d' % (MONTH_NAMES[m - 1], y)
                rows.append({
                    'month': label,
                    'taxDeducted': '%.2f' % deducted,
                    'challanAmount': '%s (%d Challan)' % (('%g' % paid) if paid else '0', len(cs)),
                    'difference': '%.2f' % (deducted - paid),
                    'mapping': '%d / %d' % (with_tax, total),
                    'challans': [{
                        'id': c.id, 'month': label,
                        'challanNo': c.serial_no or c.bank_challan_no or '-',
                        'challanAmount': '%.2f' % c.total_amount,
                    } for c in cs],
                })
            quarters.append({
                'id': qid,
                'label': '%s - %s %d - %s %d' % (
                    qlabel, MONTH_NAMES[first[1] - 1][:3], first[0], MONTH_NAMES[last[1] - 1][:3], last[0]),
                'months': rows,
            })
        return quarters

    @api.model
    def export_rows(self, fy, quarter_id):
        rows = []
        for (y, m) in quarter_months(fy, quarter_id):
            for c in self.search([('year', '=', y), ('month', '=', m)]):
                rows.append([
                    '%s %d' % (MONTH_NAMES[m - 1], y), c.serial_no or '', c.total_amount,
                    c.income_tax, c.education_cess, c.surcharge, c.interest, c.others, c.penalty,
                    c.bsr_code or '', str(c.voucher_date or ''), c.bank_name or '', c.cheque_no or '',
                    str(c.payment_date or ''), c.bank_challan_no or '', c.minor_head or '',
                ])
        return rows
