import base64
import csv
import io
from datetime import datetime

import pytz

from odoo import _, api, fields, models
from odoo.exceptions import UserError

MAX_ROWS = 2000

# Fields a CSV column can be mapped to (same list as the original Import wizard).
IMPORT_FIELDS = [
    ('vehicle', 'Vehicle'),
    ('driver', 'Trip By'),
    ('departure', 'Departure Date and Time'),
    ('departure_location', 'Depature Location'),
    ('start_odo', 'Starting Odo'),
    ('arrival', 'Arrival Date and Time'),
    ('arrival_location', 'Arrival Location'),
    ('end_odo', 'Ending Odo'),
    ('comments', 'Comments'),
]
# Header text in a CSV -> field it is mapped to automatically.
HEADER_ALIASES = {
    'vehicle': 'vehicle', 'vehicle name/license/vin': 'vehicle', 'vehicle name': 'vehicle',
    'trip by': 'driver', 'driver': 'driver',
    'departure': 'departure', 'departure date and time': 'departure', 'departure date': 'departure',
    'departure location': 'departure_location', 'depature location': 'departure_location',
    'departure odometer': 'start_odo', 'starting odo': 'start_odo', 'start odo': 'start_odo',
    'arrival': 'arrival', 'arrival date and time': 'arrival', 'arrival date': 'arrival',
    'arrival location': 'arrival_location',
    'arrival odometer': 'end_odo', 'ending odo': 'end_odo', 'end odo': 'end_odo',
    'comments': 'comments', 'comment': 'comments',
}
DATE_FORMATS = {
    'MM/DD/YYYY': '%m/%d/%Y',
    'DD/MM/YYYY': '%d/%m/%Y',
    'YYYY-MM-DD': '%Y-%m-%d',
    'DD-MM-YYYY': '%d-%m-%Y',
    'MM-DD-YYYY': '%m-%d-%Y',
}
EXPORT_HEADERS = ['Vehicle', 'Status', 'Departure Date and Time', 'Depature Location',
                  'Arrival Date and Time', 'Arrival Location', 'Trip Distance', 'Trip Time', 'Trip By']
# Column start positions (pt) measured from the original report, table spans 40 -> 1150.
PDF_COL_X = [40.0, 158.345, 276.69, 426.87, 545.215, 677.17, 795.51, 913.86, 1032.2, 1150.0]


def _parse_number(text, label):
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


def _parse_datetime(text, fmt_key, label):
    text = (text or '').strip()
    if not text:
        return None
    base = DATE_FORMATS.get(fmt_key)
    if not base:
        raise ValueError(_("Select a date format for %s", label))
    for tail in (' %H:%M:%S', ' %H:%M', ''):
        try:
            return datetime.strptime(text, base + tail)
        except ValueError:
            continue
    raise ValueError(_("%(label)s '%(value)s' does not match %(fmt)s", label=label, value=text, fmt=fmt_key))


def _clean_number(value):
    text = ('%.3f' % (value or 0.0)).rstrip('0').rstrip('.')
    return text or '0'


class SimplyFleetTripImportExport(models.Model):
    _inherit = 'simply.fleet.trip'

    # ------------------------------------------------------------------
    # helpers
    # ------------------------------------------------------------------
    @api.model
    def _sf_read_csv(self, file_b64, filename):
        if not (filename or '').lower().endswith('.csv'):
            raise UserError(_("Please choose a .csv file."))
        try:
            raw = base64.b64decode(file_b64 or b'')
            text = raw.decode('utf-8-sig')
        except Exception:
            raise UserError(_("The file could not be read. Save it as CSV (UTF-8) and try again."))
        rows = [r for r in csv.reader(io.StringIO(text)) if any(c.strip() for c in r)]
        if len(rows) < 2:
            raise UserError(_("The file has no data rows."))
        if len(rows) - 1 > MAX_ROWS:
            raise UserError(_("Too many rows (maximum %s per import).", MAX_ROWS))
        return rows

    @api.model
    def _sf_user_tz(self):
        return pytz.timezone(self.env.user.tz or 'UTC')

    def _sf_local(self, dt):
        if not dt:
            return None
        return pytz.utc.localize(dt).astimezone(self._sf_user_tz())

    # ------------------------------------------------------------------
    # Import
    # ------------------------------------------------------------------
    @api.model
    def sf_trip_import_preview(self, file_b64, filename):
        """Step 1 -> 2: column headers, first data row and an automatic mapping."""
        rows = self._sf_read_csv(file_b64, filename)
        headers, sample = rows[0], rows[1]
        columns, used = [], set()
        for idx, head in enumerate(headers):
            key = HEADER_ALIASES.get((head or '').strip().lower())
            if key in used:
                key = None
            if key:
                used.add(key)
            columns.append({'index': idx, 'header': head, 'sample': sample[idx] if idx < len(sample) else '',
                            'field': key or '', 'include': bool(key)})
        return {
            'columns': columns,
            'total': len(rows) - 1,
            'fields': [{'key': k, 'label': label} for k, label in IMPORT_FIELDS],
            'date_formats': list(DATE_FORMATS),
        }

    @api.model
    def sf_trip_import(self, file_b64, filename, mapping, date_formats=None, dry_run=True):
        """mapping: {column index (str): field key}; date_formats: {field key: format name}."""
        self.check_access_rights('create')
        rows = self._sf_read_csv(file_b64, filename)
        col = {}
        for idx, key in (mapping or {}).items():
            if key:
                if key in col:
                    raise UserError(_("'%s' is mapped to more than one column.", dict(IMPORT_FIELDS).get(key, key)))
                col[key] = int(idx)
        for need in ('vehicle', 'departure'):
            if need not in col:
                raise UserError(_("Map a column to '%s'.", dict(IMPORT_FIELDS)[need]))
        date_formats = date_formats or {}
        tz = self._sf_user_tz()
        vehicles = {v.name.strip().lower(): v for v in
                    self.env['simply.fleet.vehicle'].with_context(active_test=False).search([])}
        drivers = {e.name.strip().lower(): e for e in self.env['hr.employee'].search([])}
        errors, vals_list = [], []
        for offset, row in enumerate(rows[1:], start=2):
            cell = lambda key: (row[col[key]].strip() if key in col and col[key] < len(row) else '')
            try:
                vehicle = vehicles.get(cell('vehicle').lower())
                if not vehicle:
                    raise ValueError(_("Vehicle '%s' was not found", cell('vehicle')))
                departure = _parse_datetime(cell('departure'), date_formats.get('departure'),
                                            _("Departure Date and Time"))
                if not departure:
                    raise ValueError(_("Departure Date and Time is required"))
                arrival = _parse_datetime(cell('arrival'), date_formats.get('arrival'), _("Arrival Date and Time"))
                if arrival and arrival < departure:
                    raise ValueError(_("Arrival must be after Departure"))
                start = _parse_number(cell('start_odo'), _("Starting Odo"))
                end = _parse_number(cell('end_odo'), _("Ending Odo"))
                if start is not None and end is not None and end < start:
                    raise ValueError(_("Ending Odo must be greater than or equal to Starting Odo"))
                driver = False
                if cell('driver'):
                    driver = drivers.get(cell('driver').lower())
                    if not driver:
                        raise ValueError(_("'%s' was not found in Trip By", cell('driver')))
                to_utc = lambda d: tz.localize(d).astimezone(pytz.utc).replace(tzinfo=None) if d else False
                vals_list.append({
                    'vehicle_id': vehicle.id,
                    'driver_id': driver.id if driver else False,
                    'departure_datetime': to_utc(departure),
                    'arrival_datetime': to_utc(arrival),
                    'departure_location': cell('departure_location') or False,
                    'arrival_location': cell('arrival_location') or False,
                    'start_odo': start or 0.0,
                    'end_odo': end or 0.0,
                    'notes': cell('comments') or False,
                    'status': 'completed' if arrival else 'in_progress',
                })
            except ValueError as e:
                errors.append({'line': offset, 'message': str(e)})
        result = {'total': len(rows) - 1, 'errors': errors[:50], 'error_count': len(errors), 'created': 0}
        if not errors and not dry_run:
            self.create(vals_list)
            result['created'] = len(vals_list)
        return result

    # ------------------------------------------------------------------
    # Export (layout and values follow the original Simply Fleet report)
    # ------------------------------------------------------------------
    def _sf_export_rows(self):
        status_label = dict(self._fields['status'].selection)
        status_label['in_progress'] = 'In Progress'
        stamp = lambda dt: self._sf_local(dt).strftime('%Y-%m-%d %H.%M.%S') if dt else ''
        rows = []
        for rec in self:
            seconds = int(round((rec.trip_duration or 0.0) * 3600))
            rows.append([
                rec.vehicle_id.display_name or '',
                status_label.get(rec.status, rec.status or ''),
                stamp(rec.departure_datetime),
                rec.departure_location or '',
                stamp(rec.arrival_datetime),
                rec.arrival_location or '',
                _clean_number(rec.trip_distance),
                '%02d:%02d:%02d' % (seconds // 3600, seconds % 3600 // 60, seconds % 60),
                rec.driver_id.name or '',
            ])
        return rows

    @api.model
    def _sf_export_records(self, ids):
        records = self.browse(ids or []).exists()
        records.check_access_rights('read')
        records.check_access_rule('read')
        return records

    @api.model
    def sf_trip_export_csv(self, ids):
        records = self._sf_export_records(ids)
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator='\n')
        writer.writerow(EXPORT_HEADERS)
        writer.writerows(records._sf_export_rows())
        return buf.getvalue().rstrip('\n')

    @api.model
    def sf_trip_export_pdf(self, ids, created_on=''):
        from reportlab.lib.colors import HexColor, white
        from reportlab.lib.pagesizes import A3, landscape
        from reportlab.lib.utils import simpleSplit
        from reportlab.pdfgen import canvas

        rows = self._sf_export_records(ids)._sf_export_rows()
        page_w, page_h = landscape(A3)
        left, right = PDF_COL_X[0], PDF_COL_X[-1]
        head_h, line_h, pad = 21.5, 11.5, 5.0
        top_first, top_next, bottom = 100.0, 40.0, page_h - 50.0
        navy, grey, border = HexColor('#2e4054'), HexColor('#505050'), HexColor('#c7c7c7')
        black = HexColor('#000000')
        title = 'Trips'
        user_name = self.env.user.name or ''

        buf = io.BytesIO()
        pdf = canvas.Canvas(buf, pagesize=(page_w, page_h))
        pdf.setTitle(title)

        def y(top):
            return page_h - top

        def footer():
            pdf.setFillColor(black)
            pdf.setFont('Helvetica', 11)
            pdf.drawString(left, y(page_h - 10.0), 'Created On: %s' % created_on)

        def head(top):
            pdf.setFillColor(navy)
            pdf.rect(left, y(top + head_h), right - left, head_h, stroke=0, fill=1)
            pdf.setFillColor(white)
            pdf.setFont('Helvetica-Bold', 10)
            for i, text in enumerate(EXPORT_HEADERS):
                pdf.drawString(PDF_COL_X[i] + pad, y(top + 13.5), text)
            pdf.setStrokeColor(border)
            pdf.setLineWidth(0.25)
            pdf.rect(left, y(top + head_h), right - left, head_h, stroke=1, fill=0)

        pdf.setFillColor(black)
        pdf.setFont('Helvetica', 12)
        pdf.drawString(left, y(40.0), title)
        pdf.setFont('Helvetica', 11)
        pdf.drawString(left, y(70.0), 'Report generated by %s via Simply Fleet' % user_name)
        top = top_first
        head(top)
        top += head_h
        for row in rows:
            cells = [simpleSplit(txt, 'Helvetica', 10, PDF_COL_X[i + 1] - PDF_COL_X[i] - 2 * pad) or ['']
                     for i, txt in enumerate(row)]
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
            for x in PDF_COL_X[1:-1]:
                pdf.line(x, y(top), x, y(top + height))
            pdf.setFillColor(grey)
            pdf.setFont('Helvetica', 10)
            for i, lines in enumerate(cells):
                for n, line in enumerate(lines):
                    pdf.drawString(PDF_COL_X[i] + pad, y(top + 13.5 + n * line_h), line)
            top += height
        footer()
        pdf.save()
        return base64.b64encode(buf.getvalue()).decode()

    # ------------------------------------------------------------------
    # Per-trip costs for the totals row (Fill-up / Expense / Income)
    # ------------------------------------------------------------------
    @api.model
    def sf_trip_costs(self, ids):
        trips = self.browse(ids or []).exists()
        trips.check_access_rights('read')
        trips.check_access_rule('read')
        FuelLog = self.env['simply.fleet.fuel.log']
        costs = {}
        for trip in trips:
            domain = [('vehicle_id', '=', trip.vehicle_id.id), ('datetime', '>=', trip.departure_datetime)]
            if trip.arrival_datetime:
                domain.append(('datetime', '<=', trip.arrival_datetime))
            fillup = sum(FuelLog.search(domain).mapped('total_amount'))
            expense = sum(self.env['simply.fleet.trip.expense'].search([('trip_id', '=', trip.id)]).mapped('grand_total'))
            income = sum(self.env['simply.fleet.trip.income'].search([('trip_id', '=', trip.id)]).mapped('amount'))
            if fillup or expense or income:
                costs[str(trip.id)] = {'fillup': fillup, 'expense': expense, 'income': income}
        return {'currency': self.env.company.currency_id.name or 'INR', 'costs': costs}
