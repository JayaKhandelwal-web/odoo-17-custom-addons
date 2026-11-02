import base64
import io

from odoo import api, fields, models
from odoo.exceptions import UserError

MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar']


class KredilyForm16(models.Model):
    """One Form 16 (Part A + Part B in a single PDF) per employee and
    financial year, built from the pay register. "Release" makes it visible
    to the employee in My Pay."""
    _name = 'kredily.form16'
    _description = 'Kredily Form 16'
    _order = 'financial_year desc, employee_id'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    financial_year = fields.Char(required=True, index=True)
    pdf = fields.Binary(attachment=True)
    generated_on = fields.Datetime()
    released_on = fields.Datetime()

    _sql_constraints = [('emp_fy_uniq', 'unique(employee_id, financial_year)',
                         'Form 16 already exists for this employee and year.')]

    @api.model
    def _fy_start(self, fy):
        try:
            return int(str(fy).split('-')[0])
        except ValueError:
            raise UserError('Invalid financial year.')

    def _row(self):
        self.ensure_one()
        emp = self.employee_id
        return {
            'id': self.id,
            'emp_code': emp.kredily_employee_code or '',
            'employeeName': emp.name,
            'partA': 'Generated' if self.pdf else '-',
            'partB': 'Generated' if self.pdf else '-',
            'panNo': (emp.kredily_pan_number or '') if 'kredily_pan_number' in emp._fields else '',
            'generatedDate': fields.Datetime.to_string(self.generated_on)[:10] if self.generated_on else '',
            'releasedOn': fields.Datetime.to_string(self.released_on)[:10] if self.released_on else '',
        }

    @api.model
    def list_rows(self, fy, search=''):
        domain = [('financial_year', '=', fy)]
        if search:
            domain.append(('employee_id.name', 'ilike', search))
        return [r._row() for r in self.search(domain)]

    @api.model
    def generate(self, fy):
        """(Re)build Form 16 for every employee who has pay data in `fy`."""
        year = self._fy_start(fy)
        Register = self.env['kredily.pay.register']
        regs = Register.search([('payroll_id.period_start', '>=', '%d-04-01' % year),
                                ('payroll_id.period_start', '<=', '%d-03-31' % (year + 1)),
                                ('payroll_status', '=', 'completed'), ('employee_id.active', '=', True)])
        employees = regs.mapped('employee_id')
        if not employees:
            raise UserError('No completed payroll found for FY %s, so there is nothing to generate.' % fy)
        done = 0
        for emp in employees:
            rec = self.search([('employee_id', '=', emp.id), ('financial_year', '=', fy)], limit=1)
            if rec and rec.released_on:
                continue  # already released: keep what the employee has
            pdf = self._build_pdf(emp, year, regs.filtered(lambda r: r.employee_id == emp))
            vals = {'pdf': base64.b64encode(pdf), 'generated_on': fields.Datetime.now()}
            if rec:
                rec.write(vals)
            else:
                self.create(dict(vals, employee_id=emp.id, financial_year=fy))
            done += 1
        self.env['kredily.compliance.audit.log'].record('Generate Form 16', done)
        return {'generated': done}

    @api.model
    def release(self, fy):
        recs = self.search([('financial_year', '=', fy), ('pdf', '!=', False), ('released_on', '=', False)])
        if not recs:
            raise UserError('Nothing to release: generate Form 16 first.')
        recs.write({'released_on': fields.Datetime.now()})
        self.env['kredily.compliance.audit.log'].record('Release Form 16', len(recs))
        return {'released': len(recs)}

    @api.model
    def my_forms(self, employee):
        return [{'id': r.id, 'financial_year': r.financial_year,
                 'released_on': fields.Datetime.to_string(r.released_on)[:10]}
                for r in self.sudo().search([('employee_id', '=', employee.id), ('released_on', '!=', False)])]

    def _build_pdf(self, emp, year, regs):
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

        company = self.env.company
        tax = self.env['kredily.pay.register'].tax_summary(emp, year)
        styles = getSampleStyleSheet()
        grid = [('FONTSIZE', (0, 0), (-1, -1), 8.5), ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#cfd6e4')),
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#f1f4fb')),
                ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold')]

        def money(v):
            return '{:,.0f}'.format(v or 0)

        buf = io.BytesIO()
        doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=16 * mm, bottomMargin=16 * mm,
                                leftMargin=16 * mm, rightMargin=16 * mm)
        el = [Paragraph('FORM NO. 16 - PART A', styles['Title']),
              Paragraph('Certificate under section 203 of the Income-tax Act, 1961 for tax deducted at source on salary',
                        styles['Normal']), Spacer(1, 8)]
        pan = emp.kredily_pan_number if 'kredily_pan_number' in emp._fields else ''
        head = [['Name and address of the Employer', 'Name and designation of the Employee'],
                ['%s\n%s' % (company.name, ', '.join(x for x in [company.street, company.city, company.zip] if x)),
                 '%s\n%s' % (emp.name, emp.job_title or '')],
                ['PAN of the Deductor: %s' % (company.vat or '-'), 'PAN of the Employee: %s' % (pan or '-')],
                ['Assessment Year: %d-%d' % (year + 1, year + 2), 'Period: 01-Apr-%d to 31-Mar-%d' % (year, year + 1)]]
        t = Table(head, colWidths=[87 * mm, 87 * mm])
        t.setStyle(TableStyle(grid))
        el += [t, Spacer(1, 10), Paragraph('Summary of tax deducted at source', styles['Heading3'])]
        by_month = {}
        for r in regs:
            by_month[r.payroll_id.period_start.month] = r
        rows = [['Month', 'Gross salary', 'Tax deducted (TDS)']]
        for i, label in enumerate(MONTHS):
            month = (i + 3) % 12 + 1
            r = by_month.get(month)
            rows.append([label, money(r.gross) if r else '-', money(r.income_tax) if r else '-'])
        rows.append(['Total', money(tax['gross']), money(tax['tax_paid'])])
        t = Table(rows, colWidths=[40 * mm, 67 * mm, 67 * mm])
        t.setStyle(TableStyle(grid + [('FONTNAME', (0, -1), (-1, -1), 'Helvetica-Bold'),
                                      ('ALIGN', (1, 1), (-1, -1), 'RIGHT')]))
        el += [t, PageBreak(), Paragraph('FORM NO. 16 - PART B', styles['Title']),
               Paragraph('Details of salary paid and tax deducted (%s tax regime)' % tax['regime'].upper(),
                         styles['Normal']), Spacer(1, 8)]
        part_b = [['Particulars', 'Amount (Rs)'],
                  ['1. Gross salary', money(tax['gross'])],
                  ['2. Less: exempt allowances / one-time payments', money(tax['exempt'])],
                  ['3. Income chargeable under the head Salaries', money(tax['gross'] - tax['exempt'])],
                  ['4. Less: standard deduction', money(tax['std_deduction'])],
                  ['5. Less: professional tax', money(tax['pt'])],
                  ['6. Less: HRA exemption', money(tax['hra_exemption'])],
                  ['7. Less: Chapter VI-A (80C + 80D)', money(tax['c80'] + tax['d80'])],
                  ['8. Total taxable income', money(tax['taxable'])],
                  ['9. Tax on total income', money(tax['tax_on_income'])],
                  ['10. Less: rebate u/s 87A', money(tax['rebate'])],
                  ['11. Add: health and education cess (4%)', money(tax['cess'])],
                  ['12. Total tax payable', money(tax['total_tax'])],
                  ['13. Tax deducted at source', money(tax['tax_paid'])],
                  ['14. Balance tax', money(max(tax['total_tax'] - tax['tax_paid'], 0))]]
        t = Table(part_b, colWidths=[124 * mm, 50 * mm])
        t.setStyle(TableStyle(grid + [('ALIGN', (1, 1), (1, -1), 'RIGHT')]))
        el += [t, Spacer(1, 14), Paragraph('This is a system generated certificate.', styles['Italic'])]
        doc.build(el)
        return buf.getvalue()
