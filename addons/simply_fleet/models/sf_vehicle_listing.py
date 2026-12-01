import base64
import csv
import io
from datetime import datetime

from odoo import api, fields, models, _
from odoo.exceptions import UserError

LISTING_DEFAULT_LIMIT = 50
LISTING_MAX_LIMIT = 1000
PDF_ROW_CAP = 2000
CSV_ROW_CAP = 20000

# Export columns, in the default Manage-Columns order. (key, header, row key)
SF_VEHICLE_EXPORT_COLUMNS = [
    ('vehicle', 'Vehicle', 'name'),
    ('year', 'Year', 'year'),
    ('type', 'Type', 'type_name'),
    ('status', 'Status', 'status'),
    ('operational_status', 'Operational Status', 'operational_status'),
    ('make', 'Make', 'brand'),
    ('model', 'Model', 'model'),
    ('license', 'License', 'license_number'),
    ('vin_serial', 'VIN / Serial #', 'chassis_number'),
    ('primary_meter', 'Primary Meter', 'primary_meter_label'),
    ('fuel_type', 'Fuel Type', 'fuel_type_label'),
    ('current_odometer', 'Current Odometer', 'current_odometer_text'),
    ('group', 'Group', 'group_name'),
    ('custom_specs', 'Custom Specs', 'custom_specs_display'),
]

# Sort key -> list of ORM order terms (direction is applied to every term).
SF_VEHICLE_ORDER_KEYS = {
    'name': ['name'],
    'year': ['year'],
    'type': ['vehicle_type_name'],
    'status': ['sf_status_rank'],
    'operational_status': ['sf_operational_rank'],
    'make': ['brand'],
    'model': ['model'],
    'license': ['license_number'],
    'vin_serial': ['chassis_number'],
    'primary_meter': ['primary_meter'],
    'fuel_type': ['fuel_type'],
    'current_odometer': ['current_odometer'],
    'group': ['group_id'],
    'custom_specs': ['custom_specs_display'],
}


def sf_like_escape(value):
    """Escape LIKE wildcards so user text is matched literally by =ilike."""
    return str(value).replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')


def sf_downtime_seconds(initial_state, start, transitions, now):
    """Seconds spent in state 'maintenance' between start and now.

    :param initial_state: state of the vehicle at ``start``
    :param start: datetime the observation begins (vehicle create date)
    :param transitions: ascending list of (datetime, new_state)
    :param now: datetime the observation ends
    """
    total = 0.0
    state, since = initial_state, start
    for when, new_state in transitions:
        when = max(min(when, now), since)
        if state == 'maintenance':
            total += (when - since).total_seconds()
        state, since = new_state, when
    if state == 'maintenance' and now > since:
        total += (now - since).total_seconds()
    return int(total)


class SimplyFleetVehicleListing(models.Model):
    _inherit = 'simply.fleet.vehicle'

    # ------------------------------------------------------------------
    # Domain / order
    # ------------------------------------------------------------------
    @api.model
    def _sf_list(self, value):
        """Only lists of plain strings are accepted for multi-select filters."""
        return [v for v in value if isinstance(v, str)] if isinstance(value, (list, tuple)) else []

    @api.model
    def _sf_text_domain(self, field_name, spec):
        """Domain for an {op, value} text filter; blank value means no filter."""
        if not isinstance(spec, dict):
            return []
        value = str(spec.get('value') or '').strip()
        if not value:
            return []
        op = str(spec.get('op') or 'contains').lower().replace(' ', '').replace('_', '')
        esc = sf_like_escape(value)
        if op == 'is':
            return [(field_name, '=ilike', esc)]
        if op in ('isnot', 'not'):
            # "Is Not" keeps blanks: a NULL never equals the value
            return ['|', (field_name, '=', False), '!', (field_name, '=ilike', esc)]
        if op == 'notcontains':
            return ['|', (field_name, '=', False), '!', (field_name, '=ilike', '%' + esc + '%')]
        return [(field_name, '=ilike', '%' + esc + '%')]

    @api.model
    def _sf_status_domain(self, statuses):
        """Active/Inactive values are OR-ed, In/Out of Service values are OR-ed; the two groups AND."""
        statuses = {s for s in (statuses or []) if isinstance(s, str)}
        active_dom = [('active', '=', True), ('state', '!=', 'inactive')]
        inactive_dom = ['|', ('active', '=', False), ('state', '=', 'inactive')]
        parts = {
            'active': active_dom,
            'inactive': inactive_dom,
            'in_service': active_dom + [('state', '=', 'active')],
            'out_of_service': active_dom + [('state', '=', 'maintenance')],
        }
        domain = []
        for group in (('active', 'inactive'), ('in_service', 'out_of_service')):
            chosen = [s for s in group if s in statuses]
            if len(chosen) == 1:
                domain += parts[chosen[0]]
            elif len(chosen) == 2 and group[0] == 'in_service':
                domain += active_dom  # In Service + Out of Service = every active vehicle
            # Active + Inactive together is the whole set: no constraint
        return domain

    @api.model
    def _sf_listing_domain(self, params):
        """Search domain for the vehicle listing; reused by the exports."""
        params = params if isinstance(params, dict) else {}
        filters = params.get('filters')
        filters = filters if isinstance(filters, dict) else {}
        domain = []

        keyword = str(params.get('keyword') or '').strip()
        if keyword:
            domain.append(('name', '=ilike', '%' + sf_like_escape(keyword) + '%'))
        group_id = params.get('group_id')
        if isinstance(group_id, int) and not isinstance(group_id, bool) and group_id > 0:
            domain.append(('group_id', '=', group_id))

        statuses = params.get('statuses')
        domain += self._sf_status_domain(statuses if isinstance(statuses, (list, tuple, set)) else [])

        domain += self._sf_text_domain('brand', filters.get('make'))
        domain += self._sf_text_domain('model', filters.get('model'))
        domain += self._sf_text_domain('vehicle_type_name', filters.get('vehicle_type'))

        fuel_valid = {k for k, _l in self._fields['fuel_type'].selection}
        fuel_types = [f for f in self._sf_list(filters.get('fuel_types')) if f in fuel_valid]
        if fuel_types:
            domain.append(('fuel_type', 'in', fuel_types))
        meter_valid = {k for k, _l in self._fields['primary_meter'].selection}
        meters = [m for m in self._sf_list(filters.get('primary_meters')) if m in meter_valid]
        if meters:
            domain.append(('primary_meter', 'in', meters))
        cond_valid = {k for k, _l in self._fields['asset_condition'].selection}
        conds = [c for c in self._sf_list(filters.get('asset_conditions')) if c in cond_valid]
        if conds:
            domain.append(('asset_condition', 'in', conds))

        specs = str(filters.get('custom_specs') or '').strip()
        if specs:
            domain.append(('custom_specs_display', '=ilike', '%' + sf_like_escape(specs) + '%'))

        details = str(filters.get('doc_details') or '').strip()
        if details:
            if self.env['simply.fleet.document'].check_access_rights('read', raise_exception=False):
                like = '%' + sf_like_escape(details) + '%'
                # explicit active=True: the listing runs with active_test=False, which would
                # otherwise let archived documents match
                domain.append(('document_ids', 'any', [
                    ('active', '=', True),
                    '|', '|', '|',
                    ('name', '=ilike', like),
                    ('document_number', '=ilike', like),
                    ('issuing_authority', '=ilike', like),
                    ('custom_details', '=ilike', like)]))
            else:
                domain.append(('id', '=', 0))  # cannot see documents -> nothing can match

        odo = filters.get('odometer')
        if isinstance(odo, dict) and odo.get('op'):
            op = odo['op']
            try:
                if op in ('gt', 'lt', 'eq'):
                    domain.append(('current_odometer', {'gt': '>', 'lt': '<', 'eq': '='}[op],
                                   float(odo.get('value'))))
                elif op == 'between':
                    lo, hi = float(odo.get('from')), float(odo.get('to'))
                    domain += [('current_odometer', '>=', min(lo, hi)), ('current_odometer', '<=', max(lo, hi))]
            except (TypeError, ValueError):
                pass  # unparsable number: ignore the odometer filter
        return domain

    @api.model
    def _sf_listing_order(self, order):
        order = order if isinstance(order, dict) else {}
        key = order.get('key') if isinstance(order.get('key'), str) and order.get('key') in SF_VEHICLE_ORDER_KEYS else 'name'
        desc = str(order.get('dir') or 'asc').lower() == 'desc'
        terms = []
        for term in SF_VEHICLE_ORDER_KEYS[key]:
            field_name, _sep, direction = term.partition(' ')
            term_desc = (direction == 'desc') != desc  # 'active desc' flips with the requested direction
            terms.append('%s %s' % (field_name, 'desc nulls last' if term_desc else 'asc nulls first'))
        return ', '.join(terms + ['id asc'])

    @api.model
    def _sf_listing_search(self, params, offset=0, limit=None):
        """Filtered+sorted recordset (archived included), run as the caller."""
        params = params if isinstance(params, dict) else {}
        Vehicle = self.with_context(active_test=False)
        return Vehicle.search(self._sf_listing_domain(params),
                              order=self._sf_listing_order(params.get('order')),
                              offset=offset, limit=limit)

    # ------------------------------------------------------------------
    # KPIs
    # ------------------------------------------------------------------
    @api.model
    def _sf_downtime_total(self, vehicles):
        """Total out-of-service seconds over ``vehicles`` (already ACL-filtered)."""
        # archived vehicles never accrue downtime
        vehicles = vehicles.filtered('active')
        if not vehicles:
            return 0
        now = fields.Datetime.now()
        # sudo reason: mail.tracking.value is readable by the system group only. The read
        # is limited to field 'state' of vehicles the caller could already search, and
        # nothing but timestamps/state values is read.
        tracking = self.env['mail.tracking.value'].sudo().search_read(
            [('field_id.name', '=', 'state'),
             ('field_id.model', '=', 'simply.fleet.vehicle'),
             ('mail_message_id.model', '=', 'simply.fleet.vehicle'),
             ('mail_message_id.res_id', 'in', vehicles.ids)],
            ['mail_message_id', 'old_value_char', 'new_value_char', 'create_date'],
            order='id asc',
        )
        message_res = {}
        if tracking:
            msgs = self.env['mail.message'].sudo().browse([t['mail_message_id'][0] for t in tracking])
            message_res = {m.id: m.res_id for m in msgs}
        # tracking stores the display label, so accept the English label, the label in the
        # caller's language and the raw selection key
        labels = {label: key for key, label in self._fields['state'].selection}
        labels.update({label: key for key, label in self._fields['state']._description_selection(self.env)})
        keys = set(labels.values())

        def norm(txt):
            return txt if txt in keys else labels.get(txt)

        per_vehicle = {}
        for t in tracking:
            per_vehicle.setdefault(message_res.get(t['mail_message_id'][0]), []).append(t)
        total = 0
        for veh in vehicles:
            rows = per_vehicle.get(veh.id, [])
            start = veh.create_date or now
            initial = norm(rows[0]['old_value_char']) if rows else veh.state
            transitions = [(t['create_date'], norm(t['new_value_char'])) for t in rows]
            total += sf_downtime_seconds(initial or veh.state, start, transitions, now)
        return total

    # ------------------------------------------------------------------
    # Public RPC
    # ------------------------------------------------------------------
    @api.model
    def _sf_listing_rows(self, vehicles):
        meter_labels = dict(self._fields['primary_meter'].selection)
        fuel_labels = dict(self._fields['fuel_type'].selection)
        cond_labels = dict(self._fields['asset_condition'].selection)
        doc_counts = {}
        Document = self.env['simply.fleet.document']
        if vehicles and Document.check_access_rights('read', raise_exception=False):
            groups = Document.read_group([('vehicle_id', 'in', vehicles.ids), ('active', '=', True)],
                                         ['vehicle_id'], ['vehicle_id'])
            doc_counts = {g['vehicle_id'][0]: g['vehicle_id_count'] for g in groups}
        rows = []
        for v in vehicles:
            unit = v._sf_odometer_unit()
            rows.append({
                'id': v.id,
                'name': v.name or '',
                'year': v.year or 0,
                'type_name': v.vehicle_type_name or '',
                'status': v._sf_status(),
                'operational_status': v._sf_operational_status(),
                'brand': v.brand or '',
                'model': v.model or '',
                'license_number': v.license_number or '',
                'chassis_number': v.chassis_number or '',
                'primary_meter': v.primary_meter or '',
                'primary_meter_label': meter_labels.get(v.primary_meter, ''),
                'fuel_type_label': fuel_labels.get(v.fuel_type, ''),
                'current_odometer': v.current_odometer or 0.0,
                'odometer_unit': unit,
                'group_name': v.group_id.name or '',
                'custom_specs_display': v.custom_specs_display or '',
                'document_count': doc_counts.get(v.id, 0),
                'asset_condition': v.asset_condition or '',
                'asset_condition_label': cond_labels.get(v.asset_condition, ''),
            })
        return rows

    @api.model
    def sf_vehicle_listing(self, params=None):
        params = params if isinstance(params, dict) else {}
        self.check_access_rights('read')
        domain = self._sf_listing_domain(params)
        Vehicle = self.with_context(active_test=False)
        try:
            offset = max(int(params.get('offset') or 0), 0)
            limit = int(params.get('limit') or LISTING_DEFAULT_LIMIT)
        except (TypeError, ValueError):
            offset, limit = 0, LISTING_DEFAULT_LIMIT
        limit = min(max(limit, 1), LISTING_MAX_LIMIT)

        total = Vehicle.search_count(domain)
        page = self._sf_listing_search(params, offset=offset, limit=limit)
        active_count = Vehicle.search_count(
            domain + [('active', '=', True), ('state', '!=', 'inactive')])
        filtered = Vehicle.search(domain)  # downtime KPI covers the whole filtered set, not the page
        return {
            'rows': self._sf_listing_rows(page),
            'total': total,
            'kpi': {
                'active_count': active_count,
                'downtime_seconds': self._sf_downtime_total(filtered),
            },
            'can_manage': self.check_access_rights('create', raise_exception=False)
            and self.check_access_rights('write', raise_exception=False),
        }

    # ------------------------------------------------------------------
    # Export
    # ------------------------------------------------------------------
    @api.model
    def _sf_export_cell(self, value):
        """CSV cell text; neutralise spreadsheet formula injection."""
        text = '' if value is None or value is False else str(value)
        if text and text[0] in ('=', '+', '-', '@', '\t', '\r'):
            text = "'" + text
        return text

    @api.model
    def _sf_export_rows(self, vehicles):
        rows = self._sf_listing_rows(vehicles)
        for r in rows:
            odo = r['current_odometer']
            r['current_odometer_text'] = ('%s %s' % (('%.1f' % odo).rstrip('0').rstrip('.'), r['odometer_unit'])
                                          if odo else '')
            r['year'] = r['year'] or ''
        return rows

    @api.model
    def sf_vehicle_export_csv(self, params=None):
        params = dict(params) if isinstance(params, dict) else {}
        self.check_access_rights('read')
        total = self.with_context(active_test=False).search_count(self._sf_listing_domain(params))
        if total > CSV_ROW_CAP:
            raise UserError(_('Too many vehicles to export (%(total)s). Narrow the filters to %(cap)s vehicles or fewer.',
                              total=total, cap=CSV_ROW_CAP))
        vehicles = self._sf_listing_search(params)  # whole filtered + sorted set
        out = io.StringIO()
        writer = csv.writer(out, lineterminator='\r\n')
        writer.writerow([header for _k, header, _r in SF_VEHICLE_EXPORT_COLUMNS])
        for row in self._sf_export_rows(vehicles):
            writer.writerow([self._sf_export_cell(row.get(rk)) for _k, _h, rk in SF_VEHICLE_EXPORT_COLUMNS])
        content = out.getvalue().encode('utf-8-sig')  # BOM so Excel reads UTF-8
        return {
            'filename': 'vehicles_%s.csv' % datetime.now().strftime('%Y%m%d_%H%M%S'),
            'content_b64': base64.b64encode(content).decode(),
        }

    @api.model
    def sf_vehicle_export_pdf(self, params=None, column_keys=None):
        params = dict(params) if isinstance(params, dict) else {}
        self.check_access_rights('read')
        valid = [k for k, _h, _r in SF_VEHICLE_EXPORT_COLUMNS]
        keys = [k for k in (column_keys if isinstance(column_keys, (list, tuple)) else valid) if k in valid]
        if 'vehicle' not in keys:
            keys.insert(0, 'vehicle')
        keys = [k for k in valid if k in keys]
        # re-run the same (compact) listing params in the report, as the viewing user
        params = {k: v for k, v in params.items() if k not in ('offset', 'limit')}
        total = self.with_context(active_test=False).search_count(self._sf_listing_domain(params))
        if not total:
            raise UserError(_('There are no vehicles to export.'))
        report = self.env.ref('simply_fleet.action_report_sf_vehicle_list')
        return report.report_action(self.browse(), data={'params': params, 'column_keys': keys})


class ReportSfVehicleList(models.AbstractModel):
    _name = 'report.simply_fleet.report_sf_vehicle_list'
    _description = 'Vehicle list PDF report'

    @api.model
    def _get_report_values(self, docids, data=None):
        data = data if isinstance(data, dict) else {}
        Vehicle = self.env['simply.fleet.vehicle']
        Vehicle.check_access_rights('read')
        valid = {k: (h, r) for k, h, r in SF_VEHICLE_EXPORT_COLUMNS}
        cols = data.get('column_keys')
        keys = [k for k in (cols if isinstance(cols, (list, tuple)) else valid) if k in valid] or list(valid)
        total = Vehicle.with_context(active_test=False).search_count(Vehicle._sf_listing_domain(data.get('params')))
        vehicles = Vehicle._sf_listing_search(data.get('params'), limit=PDF_ROW_CAP)
        rows = Vehicle._sf_export_rows(vehicles)
        return {
            'doc_ids': vehicles.ids,
            'doc_model': 'simply.fleet.vehicle',
            'headers': [valid[k][0] for k in keys],
            'lines': [[r.get(valid[k][1]) if r.get(valid[k][1]) not in (None, False) else '' for k in keys]
                      for r in rows],
            'total': total,
            'truncated': total > PDF_ROW_CAP,
            'cap': PDF_ROW_CAP,
            'printed_on': fields.Datetime.now(),
            'company': self.env.company,
        }
