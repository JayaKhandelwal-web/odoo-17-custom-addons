import base64
import binascii
import csv
import datetime
import io
import math
import re

from odoo import _, api, models
from odoo.exceptions import AccessError, UserError

_SF_IMPORT_MAX_BYTES = 2 * 1024 * 1024
_SF_IMPORT_MAX_ROWS = 5000

# key, label, required, header aliases (normalised); order = original app's order
_SF_IMPORT_TARGETS = (
    ('name', 'Vehicle Name', True, ('vehiclename', 'name', 'vehicle')),
    ('vehicle_type', 'Vehicle Type', True, ('vehicletype', 'type')),
    ('fuel_tank_capacity', 'Fuel Tank Capacity', True,
     ('fueltankcapacity', 'tankcapacity', 'fueltank')),
    ('brand', 'Make', False, ('make', 'brand')),
    ('model', 'Model', False, ('model',)),
    ('year', 'Year', False, ('year',)),
    ('license_number', 'License #', False, ('license', 'licensenumber', 'licenseplate', 'platenumber')),
    ('chassis_number', 'VIN / Serial #', False,
     ('vinserial', 'vin', 'serial', 'serialnumber', 'chassisnumber', 'vinserialnumber')),
    ('group', 'Group', False, ('group', 'vehiclegroup')),
    ('fuel_type', 'Fuel Type', False, ('fueltype', 'primaryfueltype')),
    ('primary_meter', 'Primary Meter', False, ('primarymeter', 'meter')),
    ('purchase_price', 'Purchase Price', False, ('purchaseprice', 'price')),
    ('initial_odometer', 'Starting Odo', False,
     ('startingodo', 'startingodometer', 'initialodometer', 'odometer')),
    ('asset_condition', 'Asset Condition', False, ('assetcondition', 'condition')),
)

_SF_FUEL_TYPES = {
    'petrol': 'petrol', 'gas': 'petrol', 'gasoline': 'petrol', 'gaspetrol': 'petrol',
    'diesel': 'diesel', 'cng': 'cng', 'electric': 'electric', 'hybrid': 'hybrid',
    'lpg': 'lpg', 'other': 'other',
}
_SF_METERS = {
    'km': 'km', 'kms': 'km', 'kilometer': 'km', 'kilometers': 'km',
    'kilometre': 'km', 'kilometres': 'km',
    'mi': 'miles', 'mile': 'miles', 'miles': 'miles',
    'hour': 'hours', 'hours': 'hours', 'hr': 'hours', 'hrs': 'hours',
}
_SF_CONDITIONS = {
    'good': 'good', 'fair': 'fair', 'poor': 'poor', 'unserviceable': 'unserviceable',
}


def _norm(value):
    """Lower-case and drop everything but letters and digits (header/label match)."""
    return re.sub(r'[^a-z0-9]', '', (value or '').lower())


def _norm_name(value):
    """Case/whitespace-insensitive key for finding names."""
    return re.sub(r'\s+', ' ', (value or '').strip()).lower()


class SimplyFleetVehicleImport(models.Model):
    _inherit = 'simply.fleet.vehicle'

    # ------------------------------------------------------------------ file
    @api.model
    def _sf_import_check_access(self):
        if not self.env.user.has_group('simply_fleet.group_simply_fleet_manager'):
            raise AccessError(_("Only Simply Fleet managers can import vehicles."))
        self.check_access_rights('create')

    @api.model
    def _sf_import_read_csv(self, file_b64, filename):
        """Return (headers, rows) with rows = [(line_number, [cells])]."""
        if not filename or not str(filename).lower().endswith('.csv'):
            raise UserError(_("Please upload a .csv file."))
        if not file_b64 or not isinstance(file_b64, (str, bytes)):
            raise UserError(_("The file is empty."))
        if len(file_b64) > _SF_IMPORT_MAX_BYTES * 4 // 3 + 8:
            raise UserError(_("The file is larger than 2 MB."))
        try:
            raw = base64.b64decode(file_b64, validate=True)
        except (binascii.Error, ValueError):
            raise UserError(_("The file could not be read. Please upload a valid CSV file."))
        if len(raw) > _SF_IMPORT_MAX_BYTES:
            raise UserError(_("The file is larger than 2 MB."))
        if b'\x00' in raw:
            raise UserError(_("This does not look like a CSV text file."))
        try:
            text = raw.decode('utf-8-sig')
        except UnicodeDecodeError:
            raise UserError(_("The file must be UTF-8 encoded. Save it as 'CSV UTF-8' and try again."))
        if not text.strip():
            raise UserError(_("The file is empty."))
        try:
            delimiter = csv.Sniffer().sniff(text[:4096], delimiters=',;\t|').delimiter
        except csv.Error:
            delimiter = ','
        reader = csv.reader(io.StringIO(text, newline=''), delimiter=delimiter)
        headers = None
        rows = []
        try:
            for cells in reader:
                if headers is None:
                    if any((c or '').strip() for c in cells):
                        headers = [(c or '').strip() for c in cells]
                    continue
                if not any((c or '').strip() for c in cells):
                    continue
                rows.append((reader.line_num, cells))
                if len(rows) > _SF_IMPORT_MAX_ROWS:
                    raise UserError(_("The file has more than %s rows.", _SF_IMPORT_MAX_ROWS))
        except csv.Error as e:
            raise UserError(_("The CSV file is malformed: %s", e))
        if headers is None:
            raise UserError(_("The file is empty."))
        return headers, rows

    @api.model
    def _sf_import_suggest_mapping(self, headers):
        normalised = [_norm(h) for h in headers]
        mapping = {}
        for key, _label, _required, aliases in _SF_IMPORT_TARGETS:
            for alias in aliases:
                if alias in normalised:
                    mapping[key] = normalised.index(alias)
                    break
        return mapping

    # --------------------------------------------------------------- preview
    @api.model
    def sf_vehicle_import_preview(self, file_b64, filename):
        self._sf_import_check_access()
        headers, rows = self._sf_import_read_csv(file_b64, filename)
        return {
            'headers': headers,
            'sample_rows': [cells[:len(headers)] for _line, cells in rows[:5]],
            'row_count': len(rows),
            'targets': [
                {'key': k, 'label': label, 'required': required}
                for k, label, required, _aliases in _SF_IMPORT_TARGETS
            ],
            'suggested_mapping': self._sf_import_suggest_mapping(headers),
        }

    # ------------------------------------------------------------ validation
    @api.model
    def _sf_import_number(self, text, label):
        cleaned = re.sub(r'^[^\d\-+.]+', '', text.replace(',', '').replace(' ', ''))
        try:
            number = float(cleaned)
        except ValueError:
            raise ValueError(_("%s must be a number.", label))
        if not math.isfinite(number):
            raise ValueError(_("%s must be a number.", label))
        if number < 0:
            raise ValueError(_("%s cannot be negative.", label))
        return number

    @api.model
    def _sf_import_row_values(self, get):
        """Validate one row. `get(key)` returns the stripped cell or ''.
        Returns (vals, errors)."""
        vals, errors = {}, []

        def required(key, label):
            value = get(key)
            if not value:
                errors.append(_("%s is required.", label))
            return value

        name = required('name', 'Vehicle Name')
        vtype = required('vehicle_type', 'Vehicle Type')
        tank = required('fuel_tank_capacity', 'Fuel Tank Capacity')
        if name:
            vals['name'] = name.upper()
        if vtype:
            vals['vehicle_type'] = vtype
        if tank:
            try:
                if re.fullmatch(r'[\d.,\s+\-]+', tank):
                    self._sf_import_number(tank, _("Fuel Tank Capacity"))
                vals['fuel_tank_capacity'] = tank
            except ValueError as e:
                errors.append(str(e))
        for key in ('brand', 'model', 'license_number', 'chassis_number'):
            if get(key):
                vals[key] = get(key)
        if get('group'):
            vals['group'] = get('group')
        if get('year'):
            try:
                year = self._sf_import_number(get('year'), _("Year"))
                max_year = datetime.date.today().year + 1
                if year != int(year) or not 1900 <= year <= max_year:
                    errors.append(_("Year must be a whole year between 1900 and %s.", max_year))
                else:
                    vals['year'] = int(year)
            except ValueError as e:
                errors.append(str(e))
        for key, label in (('purchase_price', _("Purchase Price")),
                           ('initial_odometer', _("Starting Odo"))):
            if get(key):
                try:
                    vals[key] = self._sf_import_number(get(key), label)
                except ValueError as e:
                    errors.append(str(e))
        for key, label, table in (('fuel_type', _("Fuel Type"), _SF_FUEL_TYPES),
                                  ('primary_meter', _("Primary Meter"), _SF_METERS),
                                  ('asset_condition', _("Asset Condition"), _SF_CONDITIONS)):
            value = get(key)
            if not value:
                continue
            if key == 'asset_condition':
                value = re.sub(r'^\s*\d+[\s.)\-:]*', '', value)  # '1 Good' -> 'Good'
            if _norm(value) in table:
                vals[key] = table[_norm(value)]
            else:
                errors.append(_("%(label)s '%(value)s' is not recognised.", label=label, value=get(key)))
        return vals, errors

    @api.model
    def _sf_import_validate(self, file_b64, filename, mapping):
        """Parse and validate everything without writing. Returns
        (valid_rows, error_rows, will_create) where valid_rows = [vals]."""
        headers, rows = self._sf_import_read_csv(file_b64, filename)
        if not isinstance(mapping, dict):
            raise UserError(_("Please map the file columns first."))
        columns = {}
        for key, label, required, _aliases in _SF_IMPORT_TARGETS:
            ref = mapping.get(key)
            if ref is None or ref is False or ref == '':
                if required:
                    raise UserError(_("Please map the required column '%s'.", label))
                continue
            # ints are column indexes, strings are always header names
            # (a header may itself be digits, e.g. '2024')
            if isinstance(ref, str):
                if ref not in headers:
                    raise UserError(_("Invalid column selected for '%s'.", label))
                ref = headers.index(ref)
            elif isinstance(ref, bool) or not isinstance(ref, int):
                raise UserError(_("Invalid column selected for '%s'.", label))
            if not 0 <= ref < len(headers):
                raise UserError(_("Invalid column selected for '%s'.", label))
            columns[key] = ref

        # spaces, dashes and case are ignored, and archived vehicles count (same rule as the model)
        existing_names = {
            self._sf_vehicle_key(v['name'])
            for v in self.with_context(active_test=False).search_read([], ['name'])
        }
        # only ACTIVE types/groups are reused; an archived-only match is a row error
        all_types = self.env['simply.fleet.vehicle.type'].with_context(active_test=False).search([])
        all_groups = self.env['simply.fleet.vehicle.group'].with_context(active_test=False).search([])
        types = {_norm_name(t.name): t for t in all_types if t.active}
        groups = {_norm_name(g.name): g for g in all_groups if g.active}
        archived_types = {_norm_name(t.name) for t in all_types if not t.active}
        archived_groups = {_norm_name(g.name) for g in all_groups if not g.active}
        seen_names = {}
        new_types, new_groups = {}, {}
        valid, error_rows = [], []
        for line, cells in rows:
            def get(key, cells=cells):
                idx = columns.get(key)
                if idx is None or idx >= len(cells):
                    return ''
                return (cells[idx] or '').strip()
            vals, errors = self._sf_import_row_values(get)
            name = vals.get('name')
            if name:
                name_key = self._sf_vehicle_key(name)
                if name_key in existing_names:
                    errors.append(_("A vehicle named '%s' already exists.", name))
                elif name_key in seen_names:
                    errors.append(_("Duplicate vehicle name '%(name)s' (also on line %(line)s).",
                                    name=name, line=seen_names[name_key]))
                else:
                    seen_names[name_key] = line
            if vals.get('vehicle_type'):
                tk = _norm_name(vals['vehicle_type'])
                if tk not in types and tk in archived_types:
                    errors.append(_("Vehicle Type %s is archived.", vals['vehicle_type']))
            if vals.get('group'):
                gk = _norm_name(vals['group'])
                if gk not in groups and gk in archived_groups:
                    errors.append(_("Group %s is archived.", vals['group']))
            if errors:
                error_rows.append({'line': line, 'errors': errors})
                continue
            if _norm_name(vals['vehicle_type']) not in types:
                new_types.setdefault(_norm_name(vals['vehicle_type']), vals['vehicle_type'])
            if vals.get('group') and _norm_name(vals['group']) not in groups:
                new_groups.setdefault(_norm_name(vals['group']), vals['group'])
            valid.append(vals)
        return valid, error_rows, {
            'vehicle_types': list(new_types.values()),
            'groups': list(new_groups.values()),
        }, types, groups

    # ------------------------------------------------------------------- run
    @api.model
    def _sf_import_type_code(self, name, taken):
        base = re.sub(r'\s+', '_', name.strip())[:60] or 'Type'
        code, n = base, 2
        while code.lower() in taken:
            code = '%s_%s' % (base, n)
            n += 1
        taken.add(code.lower())
        return code

    @api.model
    def sf_vehicle_import_run(self, file_b64, filename, mapping, dry_run=True):
        """Validate (and, when dry_run is falsy and every row is fine, create)
        vehicles from the CSV. All-or-nothing: any row error writes nothing."""
        self._sf_import_check_access()
        valid, error_rows, will_create, types, groups = self._sf_import_validate(
            file_b64, filename, mapping)
        result = {
            'ok': not error_rows,
            'created_count': 0,
            'row_count': len(valid) + len(error_rows),
            'valid_count': len(valid),
            'rows': error_rows,
            'will_create': will_create,
        }
        if dry_run or error_rows or not valid:
            return result
        Type = self.env['simply.fleet.vehicle.type']
        Group = self.env['simply.fleet.vehicle.group']
        with self.env.cr.savepoint():
            taken_codes = {c.lower() for c in
                           Type.with_context(active_test=False).search([]).mapped('code') if c}
            for vals in valid:
                tkey = _norm_name(vals['vehicle_type'])
                vtype = types.get(tkey)
                if not vtype:
                    vtype = Type.create({
                        'name': vals['vehicle_type'],
                        'code': self._sf_import_type_code(vals['vehicle_type'], taken_codes),
                    })
                    types[tkey] = vtype
                vals['vehicle_type_id'] = vtype.id
                del vals['vehicle_type']
                gname = vals.pop('group', None)
                if gname:
                    gkey = _norm_name(gname)
                    group = groups.get(gkey)
                    if not group:
                        group = Group.create({'name': gname})
                        groups[gkey] = group
                    vals['group_id'] = group.id
            vehicles = self.with_context(mail_create_nolog=True).create(valid)
        result['created_count'] = len(vehicles)
        return result
