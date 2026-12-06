import base64
import csv
import io
from datetime import datetime

from odoo import _, api, models
from odoo.exceptions import UserError

MAX_ROWS = 2000
HEADER_ALIASES = {
    'vehicle': 'vehicle', 'vehicle name': 'vehicle',
    'entered by': 'driver', 'driver': 'driver',
    'date': 'date',
    'starting odo': 'start', 'start odo': 'start', 'starting odometer': 'start',
    'ending odo': 'end', 'end odo': 'end', 'ending odometer': 'end',
    'distance': 'distance',
    'comments': 'comments', 'comment': 'comments',
}
DATE_FORMATS = ('%Y-%m-%d', '%d-%m-%Y', '%d/%m/%Y')


def _num(text, label):
    text = (text or '').replace(',', '').replace('Km', '').replace('km', '').strip()
    if not text:
        return None
    try:
        value = float(text)
    except ValueError:
        raise ValueError(_("%s must be a number", label))
    if value < 0:
        raise ValueError(_("%s cannot be negative", label))
    return value


def _date(text):
    text = (text or '').strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ValueError(_("Date must look like 2026-12-31 or 31-12-2026"))


class SimplyFleetMileageImport(models.Model):
    _inherit = 'simply.fleet.mileage'

    @api.model
    def sf_mileage_import(self, file_b64, filename, dry_run=True):
        """Import Daily Mileage rows from a CSV file.

        All-or-nothing: if any row has a problem nothing is created and every
        problem is returned with its line number. With dry_run=True the file is
        only checked."""
        self.check_access_rights('create')
        if not filename or not str(filename).lower().endswith('.csv'):
            raise UserError(_("Please choose a .csv file."))
        try:
            text = base64.b64decode(file_b64 or '').decode('utf-8-sig')
        except Exception:
            raise UserError(_("The file could not be read. Save it as CSV (UTF-8) and try again."))
        rows = list(csv.reader(io.StringIO(text)))
        rows = [r for r in rows if any((c or '').strip() for c in r)]
        if len(rows) < 2:
            raise UserError(_("The file has no data rows."))
        if len(rows) - 1 > MAX_ROWS:
            raise UserError(_("The file has more than %s rows. Split it into smaller files.", MAX_ROWS))
        cols = {}
        for idx, head in enumerate(rows[0]):
            key = HEADER_ALIASES.get((head or '').strip().lower())
            if key and key not in cols:
                cols[key] = idx
        for need in ('vehicle', 'date'):
            if need not in cols:
                raise UserError(_("Column '%s' is missing in the file.", need.capitalize()))
        if 'distance' not in cols and not ('start' in cols and 'end' in cols):
            raise UserError(_("The file needs Starting Odo and Ending Odo columns, or a Distance column."))

        vehicles = {v.name.strip().lower(): v for v in
                    self.env['simply.fleet.vehicle'].with_context(active_test=False).search([])}
        drivers = {e.name.strip().lower(): e for e in self.env['hr.employee'].search([])}
        errors, vals_list = [], []
        for offset, row in enumerate(rows[1:], start=2):
            cell = lambda key: (row[cols[key]].strip() if key in cols and cols[key] < len(row) else '')
            try:
                vehicle = vehicles.get(cell('vehicle').lower())
                if not vehicle:
                    raise ValueError(_("Vehicle '%s' was not found", cell('vehicle')))
                date = _date(cell('date'))
                start, end, dist = _num(cell('start'), _("Starting Odo")), _num(cell('end'), _("Ending Odo")), \
                    _num(cell('distance'), _("Distance"))
                driver = False
                if cell('driver'):
                    driver = drivers.get(cell('driver').lower())
                    if not driver:
                        raise ValueError(_("'%s' was not found in Entered By", cell('driver')))
                vals = {'vehicle_id': vehicle.id, 'date': date, 'comments': cell('comments') or False,
                        'driver_id': driver.id if driver else False}
                if start is not None and end is not None:
                    if end < start:
                        raise ValueError(_("Ending Odo must be greater than or equal to Starting Odo"))
                    vals.update(start_km=start, end_km=end, is_distance_entry=False)
                elif dist is not None:
                    vals.update(start_km=0.0, end_km=dist, is_distance_entry=True)
                else:
                    raise ValueError(_("Enter Starting and Ending Odo, or a Distance"))
                vals_list.append(vals)
            except ValueError as e:
                errors.append({'line': offset, 'message': str(e)})
        result = {'total': len(rows) - 1, 'errors': errors[:50], 'error_count': len(errors), 'created': 0}
        if not errors and not dry_run:
            self.create(vals_list)
            result['created'] = len(vals_list)
        return result

    # ------------------------------------------------------------------
    # Export PDF  (layout measured from the original Simply Fleet report:
    # A3 landscape, Helvetica, navy header band, grey body text)
    # ------------------------------------------------------------------
    @api.model
    def sf_mileage_export_pdf(self, ids, created_on=''):
        """Return the Daily Mileage report for ``ids`` as a base64 PDF."""
        from reportlab.lib.colors import HexColor, white
        from reportlab.lib.pagesizes import A3, landscape
        from reportlab.lib.utils import simpleSplit
        from reportlab.pdfgen import canvas

        records = self.browse(ids or []).exists()
        records.check_access_rights('read')
        records.check_access_rule('read')

        def odo(val):
            text = ('%.3f' % (val or 0.0)).rstrip('0').rstrip('.')
            return text or '0'

        rows = []
        for rec in records:
            if rec.is_distance_entry or rec.end_km:
                distance = '%.3f' % (rec.distance or 0.0)
            else:
                distance = 'n/a'
            rows.append([
                rec.vehicle_id.display_name or '',
                rec.driver_id.name or '',
                rec.date.isoformat() if rec.date else '',
                odo(rec.start_km), odo(rec.end_km), distance,
                rec.comments or '',
            ])

        page_w, page_h = landscape(A3)           # 1190.55 x 841.89 pt
        left, right = 40.0, page_w - 40.0
        col_w = (right - left) / 7.0
        head_h, line_h, pad = 21.5, 11.5, 5.0
        top_first, top_next, bottom = 100.0, 40.0, page_h - 50.0
        navy, grey, border = HexColor('#2e4054'), HexColor('#505050'), HexColor('#c7c7c7')
        headers = ['Vehicle', 'Entered By', 'Date', 'Starting Odo', 'Ending Odo', 'Distance', 'Comments']
        user_name = self.env.user.name or ''

        buf = io.BytesIO()
        pdf = canvas.Canvas(buf, pagesize=(page_w, page_h))
        pdf.setTitle('Daily Mileage')

        def y(top):                               # top-down -> reportlab bottom-up
            return page_h - top

        def footer():
            pdf.setFillColor(HexColor('#000000'))
            pdf.setFont('Helvetica', 11)
            pdf.drawString(left, y(page_h - 10.0), 'Created On: %s' % created_on)

        def head(top):
            pdf.setFillColor(navy)
            pdf.rect(left, y(top + head_h), right - left, head_h, stroke=0, fill=1)
            pdf.setFillColor(white)
            pdf.setFont('Helvetica-Bold', 10)
            for i, text in enumerate(headers):
                pdf.drawString(left + i * col_w + pad, y(top + 13.5), text)
            pdf.setStrokeColor(border)
            pdf.setLineWidth(0.25)
            pdf.rect(left, y(top + head_h), right - left, head_h, stroke=1, fill=0)

        pdf.setFillColor(HexColor('#000000'))
        pdf.setFont('Helvetica', 12)
        pdf.drawString(left, y(40.0), 'Daily Mileage')
        pdf.setFont('Helvetica', 11)
        pdf.drawString(left, y(70.0), 'Report generated by %s via Simply Fleet' % user_name)
        top = top_first
        head(top)
        top += head_h
        for row in rows:
            cells = [simpleSplit(txt, 'Helvetica', 10, col_w - 2 * pad) or [''] for txt in row]
            height = max(head_h, (len(max(cells, key=len)) - 1) * line_h + head_h)
            if top + height > bottom:
                footer()
                pdf.showPage()
                top = top_next
                head(top)
                top += head_h
            pdf.setStrokeColor(border)
            pdf.setLineWidth(0.25)
            pdf.rect(left, y(top + height), right - left, height, stroke=1, fill=0)
            for i in range(1, 7):
                pdf.line(left + i * col_w, y(top), left + i * col_w, y(top + height))
            pdf.setFillColor(grey)
            pdf.setFont('Helvetica', 10)
            for i, lines in enumerate(cells):
                for n, line in enumerate(lines):
                    pdf.drawString(left + i * col_w + pad, y(top + 13.5 + n * line_h), line)
            top += height
        footer()
        pdf.save()
        return base64.b64encode(buf.getvalue()).decode()
