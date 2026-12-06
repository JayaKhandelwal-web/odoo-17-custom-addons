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
