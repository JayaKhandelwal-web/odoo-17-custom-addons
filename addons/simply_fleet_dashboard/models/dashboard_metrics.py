import json
from collections import defaultdict
from datetime import timedelta, datetime, time, date

from odoo import models, api, fields

KPI_MAX = 5
GRID_MAX = 12
PREF_PARAM = 'simply_fleet_dashboard.layout.%s'
INSIGHTS_PARAM = 'simply_fleet_dashboard.insights'

# Domains mirror the reference app (web.simplyfleet.app). Colours are the
# reference app's domain colours; labels differ between the KPI bar
# ("Inspections") and the metrics grid ("Inspections & Downtime").
DOMAINS = {
    'fuel': {'label': 'Fuel & Consumption', 'color': '#006BBB'},
    'utilization': {'label': 'Vehicle Utilization', 'color': '#6FC3B2'},
    'tco': {'label': 'Total Cost of Ownership', 'color': '#6254C7'},
    'oc': {'label': 'Operating Costs', 'color': '#30A0E0'},
    'inspections': {'label': 'Inspections & Downtime', 'kpi_label': 'Inspections', 'color': '#F2A07B'},
    'workorders': {'label': 'Work Orders', 'color': '#FFC872'},
}
GRID_DOMAIN_ORDER = ['fuel', 'utilization', 'tco', 'oc', 'inspections', 'workorders']
KPI_DOMAIN_ORDER = ['fuel', 'utilization', 'tco', 'oc', 'workorders', 'inspections']

# KPI bar catalog: (id, domain, label, format)
KPI_CATALOG = [
    ('fuel_consumption_rate', 'fuel', 'Fuel Consumption Rate - Vehicle', {'type': 'efficiency', 'decimals': 2}),
    ('fuel_cost', 'fuel', 'Fuel Cost', {'type': 'currency', 'decimals': 2, 'compact': True}),
    ('fuel_cost_per_vehicle', 'fuel', 'Fuel Cost / Vehicle', {'type': 'currency', 'decimals': 2, 'compact': True}),
    ('fuel_quantity', 'fuel', 'Fuel Consumption - Quantity', {'type': 'volume', 'decimals': 2}),
    ('avg_vehicle_age', 'utilization', 'Avg Vehicle Age', {'type': 'number', 'decimals': 1, 'unit': 'yrs'}),
    ('vehicle_utilization_rate', 'utilization', 'Utilization Rate / Day - Vehicle', {'type': 'percent', 'decimals': 2}),
    ('driver_utilization_rate', 'utilization', 'Utilization Rate / Day - Driver', {'type': 'percent', 'decimals': 2}),
    ('lifetime_fleet_tco', 'tco', 'Lifetime Fleet TCO', {'type': 'currency', 'decimals': 2, 'compact': True}),
    ('tco_per_vehicle', 'tco', 'TCO / Asset', {'type': 'currency', 'decimals': 2, 'compact': True}),
    ('tco_per_mile', 'tco', 'TCO / Mile', {'type': 'currency_per_distance', 'decimals': 2}),
    ('operating_cost', 'oc', 'Operating Cost', {'type': 'currency', 'decimals': 2, 'compact': True}),
    ('operating_cost_per_mile', 'oc', 'Operating Cost / Mile', {'type': 'currency_per_distance', 'decimals': 2}),
    ('percent_vehicles_down', 'workorders', '% Vehicles Down', {'type': 'percent', 'decimals': 2}),
    ('wo_open_count', 'workorders', 'Open Work Orders', {'type': 'count'}),
    ('percent_scheduled_wos', 'workorders', '% Scheduled WOs', {'type': 'percent', 'decimals': 2}),
    ('avg_cost_per_wo', 'workorders', 'Avg WO Cost', {'type': 'currency', 'decimals': 2, 'compact': True}),
    ('percent_vehicles_inspected', 'inspections', '% Vehicles Inspected', {'type': 'percent', 'decimals': 2}),
    ('cumulative_downtime_hours', 'inspections', 'Cumulative Downtime Hours', {'type': 'number', 'decimals': 1, 'unit': 'hrs'}),
]

# Metrics grid catalog: (id, domain, label, chart type, format)
GRID_CATALOG = [
    ('worst_mpg_vehicles', 'fuel', 'Fuel Consumption Rate – Vehicle Ranked', 'rankedBar', {'type': 'efficiency', 'decimals': 2}),
    ('worst_mpg_drivers', 'fuel', 'Fuel Consumption Rate – Driver Ranked', 'rankedBar', {'type': 'efficiency', 'decimals': 2}),
    ('fuel_cost_trend', 'fuel', 'Fuel Cost', 'timeSeries', {'type': 'currency', 'decimals': 2}),
    ('highest_spend_vehicles', 'fuel', 'Fuel Cost per Vehicle', 'rankedBar', {'type': 'currency', 'decimals': 2}),
    ('highest_spend_drivers', 'fuel', 'Fuel Cost per Driver', 'rankedBar', {'type': 'currency', 'decimals': 2}),
    ('fuel_quantity_trend', 'fuel', 'Fuel Consumption – Quantity', 'timeSeries', {'type': 'volume', 'decimals': 2}),
    ('fillup_count_vehicles', 'fuel', 'Fuel Fill-Up Count – Vehicle', 'rankedBar', {'type': 'count'}),
    ('fillup_count_drivers', 'fuel', 'Fuel Fill-Up Count – Driver', 'rankedBar', {'type': 'count'}),
    ('current_odometer_vehicles', 'utilization', 'Current Odometer – Vehicle', 'rankedBar', {'type': 'odometer', 'decimals': 2}),
    ('oldest_vehicles', 'utilization', 'Vehicle Age – Years', 'rankedBar', {'type': 'number', 'decimals': 0, 'unit': 'yrs'}),
    ('vehicle_utilization_rate_trend', 'utilization', 'Utilization Rate per Day – Vehicle', 'timeSeries', {'type': 'percent', 'decimals': 2}),
    ('driver_utilization_rate_trend', 'utilization', 'Utilization Rate per Day – Driver', 'timeSeries', {'type': 'percent', 'decimals': 2}),
    ('lifetime_fleet_tco_trend', 'tco', 'Lifetime Fleet TCO – Asset', 'timeSeries', {'type': 'currency', 'decimals': 2}),
    ('highest_tco_vehicles', 'tco', 'Cumulative TCO per Asset', 'rankedBar', {'type': 'currency', 'decimals': 2}),
    ('worst_tco_per_mile_vehicles', 'tco', 'TCO per Unit of Utilization', 'rankedBar', {'type': 'currency_per_distance', 'decimals': 2}),
    ('operating_cost_trend', 'oc', 'Operating Cost', 'timeSeries', {'type': 'currency', 'decimals': 2}),
    ('worst_operating_cost_per_mile', 'oc', 'Operating Cost per Mile', 'rankedBar', {'type': 'currency_per_distance', 'decimals': 2}),
    ('vehicles_not_inspected_trend', 'inspections', 'Vehicles Not Inspected', 'timeSeries', {'type': 'count'}),
    ('vehicles_down_per_day', 'inspections', 'Number of Vehicles Down', 'timeSeries', {'type': 'count'}),
    ('downtime_hours_per_vehicle', 'inspections', 'Downtime Hours per Vehicle', 'rankedBar', {'type': 'number', 'decimals': 2, 'unit': 'hrs'}),
    ('percent_vehicles_down_trend', 'workorders', '% Vehicles Down', 'timeSeries', {'type': 'percent', 'decimals': 2}),
    ('wo_open_count_trend', 'workorders', 'Open Work Orders', 'timeSeries', {'type': 'count'}),
    ('percent_scheduled_wos_trend', 'workorders', '% Scheduled WOs', 'timeSeries', {'type': 'percent', 'decimals': 2}),
    ('avg_cost_per_wo_trend', 'workorders', 'Total WO Cost', 'timeSeries', {'type': 'currency', 'decimals': 2}),
    ('cumulative_wo_count', 'workorders', 'Cumulative WO Count', 'timeSeries', {'type': 'count'}),
    ('wos_per_vehicle_per_month', 'workorders', 'WOs per Vehicle per Month', 'rankedBar', {'type': 'number', 'decimals': 2}),
    ('labor_hours_per_technician', 'workorders', 'Labor Hours per Technician', 'rankedBar', {'type': 'number', 'decimals': 2, 'unit': 'hrs'}),
    ('repair_reason_breakdown', 'workorders', 'Reason for Repair (RFR)', 'pie', {'type': 'count'}),
]

KPI_BY_ID = {k[0]: k for k in KPI_CATALOG}
GRID_BY_ID = {g[0]: g for g in GRID_CATALOG}

DEFAULT_KPI = ['fuel_consumption_rate', 'fuel_cost_per_vehicle', 'operating_cost', 'percent_vehicles_inspected']
DEFAULT_GRID = ['worst_mpg_vehicles', 'fuel_cost_trend', 'highest_spend_vehicles', 'fillup_count_vehicles',
                'current_odometer_vehicles', 'oldest_vehicles', 'highest_tco_vehicles', 'operating_cost_trend',
                'worst_operating_cost_per_mile']

# Layouts saved by the previous dashboard version used different keys.
LEGACY_KPI = {
    'fuel_cost_per_vehicle': 'fuel_cost_per_vehicle', 'fuel_rate_vehicle': 'fuel_consumption_rate',
    'fuel_cost': 'fuel_cost', 'fuel_qty': 'fuel_quantity', 'lifetime_fleet_tco': 'lifetime_fleet_tco',
    'tco_per_util': 'tco_per_mile', 'operating_cost': 'operating_cost',
    'operating_cost_per_mile': 'operating_cost_per_mile', 'pct_vehicles_inspected': 'percent_vehicles_inspected',
    'pct_vehicles_down': 'percent_vehicles_down', 'open_work_orders': 'wo_open_count',
    'pct_scheduled_wo': 'percent_scheduled_wos', 'wo_cost': 'avg_cost_per_wo',
}
LEGACY_GRID = {
    'fuel_rate_vehicle_ranked': 'worst_mpg_vehicles', 'fuel_rate_driver_ranked': 'worst_mpg_drivers',
    'fuel_cost': 'fuel_cost_trend', 'fuel_cost_vehicle': 'highest_spend_vehicles',
    'fuel_cost_driver': 'highest_spend_drivers', 'fuel_qty': 'fuel_quantity_trend',
    'fuel_count_vehicle': 'fillup_count_vehicles', 'fuel_count_driver': 'fillup_count_drivers',
    'odometer_vehicle': 'current_odometer_vehicles', 'vehicle_age': 'oldest_vehicles',
    'util_day_vehicle': 'vehicle_utilization_rate_trend', 'util_day_driver': 'driver_utilization_rate_trend',
    'lifetime_fleet_tco': 'lifetime_fleet_tco_trend', 'tco_cumulative_asset': 'highest_tco_vehicles',
    'tco_per_util': 'worst_tco_per_mile_vehicles', 'operating_cost': 'operating_cost_trend',
    'operating_cost_per_mile': 'worst_operating_cost_per_mile', 'vehicles_not_inspected': 'vehicles_not_inspected_trend',
    'vehicles_down': 'vehicles_down_per_day', 'downtime_hours_vehicle': 'downtime_hours_per_vehicle',
    'pct_vehicles_down': 'percent_vehicles_down_trend', 'open_work_orders': 'wo_open_count_trend',
    'pct_scheduled_wo': 'percent_scheduled_wos_trend', 'wo_cost': 'avg_cost_per_wo_trend',
    'wo_count': 'cumulative_wo_count', 'wo_per_vehicle_month': 'wos_per_vehicle_per_month',
    'wo_labor_technician': 'labor_hours_per_technician', 'wo_rfr': 'repair_reason_breakdown',
}

OPEN_WO_STATES = ['draft', 'confirmed', 'in_progress', 'paused']
RANKED_LIMIT = 5
MILES_PER_KM = 0.621371


def _clean(ids, catalog, legacy, limit):
    out = []
    for k in ids or []:
        k = k if k in catalog else legacy.get(k)
        if k and k in catalog and k not in out:
            out.append(k)
    return out[:limit]


def plural(n, one, many=None):
    return f'{n} {one if n == 1 else (many or one + "s")}'


class SimplyFleetDashboardMetrics(models.AbstractModel):
    _inherit = 'simply.fleet.dashboard'

    # ------------------------------------------------------------------
    # Layout preferences (per user)
    # ------------------------------------------------------------------

    @api.model
    def get_layout(self):
        raw = self.env['ir.config_parameter'].sudo().get_param(PREF_PARAM % self.env.uid)
        kpi, grid = list(DEFAULT_KPI), list(DEFAULT_GRID)
        if raw:
            try:
                data = json.loads(raw)
                kpi = _clean(data.get('kpi'), KPI_BY_ID, LEGACY_KPI, KPI_MAX)
                grid = _clean(data.get('grid'), GRID_BY_ID, LEGACY_GRID, GRID_MAX)
            except ValueError:
                pass
        return {'kpi': kpi, 'grid': grid}

    @api.model
    def save_layout(self, kpi, grid):
        kpi = _clean(kpi, KPI_BY_ID, LEGACY_KPI, KPI_MAX)
        grid = _clean(grid, GRID_BY_ID, LEGACY_GRID, GRID_MAX)
        self.env['ir.config_parameter'].sudo().set_param(
            PREF_PARAM % self.env.uid, json.dumps({'kpi': kpi, 'grid': grid}))
        return {'kpi': kpi, 'grid': grid}

    @api.model
    def get_catalog(self):
        def dom(d, kpi=False):
            info = DOMAINS[d]
            return {'id': d, 'name': info.get('kpi_label', info['label']) if kpi else info['label'],
                    'color': info['color']}

        kpi = []
        for d in KPI_DOMAIN_ORDER:
            items = [{'id': i, 'label': lbl, 'format': fmt} for (i, dd, lbl, fmt) in KPI_CATALOG if dd == d]
            kpi.append(dict(dom(d, True), metrics=items))
        grid = []
        for d in GRID_DOMAIN_ORDER:
            items = [{'id': i, 'label': lbl, 'chart': ch, 'format': fmt} for (i, dd, lbl, ch, fmt) in GRID_CATALOG if dd == d]
            grid.append(dict(dom(d), metrics=items))
        return {'kpi': kpi, 'grid': grid}

    # ------------------------------------------------------------------
    # Metric values
    # ------------------------------------------------------------------

    @api.model
    def get_metrics(self, kpi_ids, grid_ids, date_filter='last_90_days', group_id=0, vehicle_id=0,
                    custom_from=False, custom_to=False):
        start, end = self._get_date_range(date_filter, custom_from, custom_to)
        today = fields.Date.today()
        if not start:
            start = today - timedelta(days=365)
        end = min(end, today) if end else today
        n_days = max((end - start).days + 1, 1)
        day_list = [start + timedelta(days=i) for i in range(n_days)]
        months = max(n_days / 30.0, 1.0)

        Vehicle = self.env['simply.fleet.vehicle']
        vdomain = []
        if group_id:
            vdomain.append(('group_id', '=', int(group_id)))
        if vehicle_id:
            vdomain.append(('id', '=', int(vehicle_id)))
        vehicles = Vehicle.search(vdomain)
        active = vehicles.filtered(lambda v: v.state == 'active')
        vids = vehicles.ids
        dt_start = datetime.combine(start, time.min)
        dt_end = datetime.combine(end, time.max)

        Fuel = self.env['simply.fleet.fuel.log']
        Service = self.env['simply.fleet.vehicle.service']
        WO = self.env['simply.vehicle.work.order']
        Doc = self.env['simply.fleet.document']
        Insp = self.env['simply.fleet.vehicle.inspection']
        Mileage = self._model('simply.fleet.mileage')

        cache = {}

        def once(name, fn):
            if name not in cache:
                cache[name] = fn()
            return cache[name]

        # ── base record sets (all respect the group / asset filter) ──────
        def fuel_logs():
            return once('fuel', lambda: Fuel.search([('vehicle_id', 'in', vids), ('datetime', '>=', dt_start),
                                                     ('datetime', '<=', dt_end)]))

        def services():
            return once('svc', lambda: Service.search([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled'),
                                                       ('service_date', '>=', start), ('service_date', '<=', end)]))

        def wos_in_range():
            return once('wo', lambda: WO.search([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled'),
                                                 ('date', '>=', start), ('date', '<=', end)]))

        def wos_all():
            return once('wo_all', lambda: WO.search([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled')]))

        def mileage():
            if Mileage is None:
                return []
            return once('mil', lambda: Mileage.search([('vehicle_id', 'in', vids), ('date', '>=', start),
                                                       ('date', '<=', end)]))

        def fuel_day(r):
            return fields.Datetime.context_timestamp(self, r.datetime).date() if r.datetime else None

        # ── distance travelled in range, per vehicle ──────────────────────
        def km_by_vehicle():
            def calc():
                # Daily Mileage entries where a vehicle has them, otherwise the
                # distance between its fill-ups.
                out = defaultdict(float)
                for m in mileage():
                    out[m.vehicle_id.id] += m.distance or 0.0
                fuel_km = defaultdict(float)
                for r in fuel_logs():
                    fuel_km[r.vehicle_id.id] += r.distance_travelled or 0.0
                for vid, km in fuel_km.items():
                    if not out.get(vid):
                        out[vid] = km
                return {k: v for k, v in out.items() if v}
            return once('km', calc)

        def total_km():
            return sum(km_by_vehicle().values())

        # ── odometer: latest reading from any log, else the starting odo ──
        def current_odo():
            def calc():
                out = {v.id: v.initial_odometer or 0.0 for v in vehicles}
                for r in Fuel.search_read([('vehicle_id', 'in', vids)], ['vehicle_id', 'odometer']):
                    vid = r['vehicle_id'][0]
                    out[vid] = max(out.get(vid, 0.0), r['odometer'] or 0.0)
                if Mileage is not None:
                    for r in Mileage.search_read([('vehicle_id', 'in', vids)], ['vehicle_id', 'end_km']):
                        vid = r['vehicle_id'][0]
                        out[vid] = max(out.get(vid, 0.0), r['end_km'] or 0.0)
                return out
            return once('odo', calc)

        # ── costs ─────────────────────────────────────────────────────────
        def wo_cost(w):
            return w.grand_total or w.total_cost or 0.0

        def op_cost_by_vehicle():
            def calc():
                out = defaultdict(float)
                for r in fuel_logs():
                    out[r.vehicle_id.id] += r.total_amount or 0.0
                for r in services():
                    out[r.vehicle_id.id] += r.grand_total or 0.0
                for r in wos_in_range():
                    out[r.vehicle_id.id] += wo_cost(r)
                return out
            return once('opv', calc)

        def operating():
            return sum(op_cost_by_vehicle().values())

        def lifetime_by_vehicle():
            def calc():
                out = {v.id: v.purchase_price or 0.0 for v in vehicles}
                for r in Fuel.search([('vehicle_id', 'in', vids)]):
                    out[r.vehicle_id.id] += r.total_amount or 0.0
                for r in Service.search([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled')]):
                    out[r.vehicle_id.id] += r.grand_total or 0.0
                for r in wos_all():
                    out[r.vehicle_id.id] += wo_cost(r)
                for r in Doc.search([('vehicle_id', 'in', vids)]):
                    out[r.vehicle_id.id] += r.renewal_cost or 0.0
                return out
            return once('life', calc)

        def lifetime_km(vid):
            v = vehicles.browse(vid)
            return max(current_odo().get(vid, 0.0) - (v.initial_odometer or 0.0), 0.0)

        # ── fuel efficiency (same formula as the Fill-ups list) ───────────
        def eff_logs():
            return fuel_logs().filtered(lambda l: l.mileage > 0)

        def rate_of(logs):
            qty = sum(logs.mapped('liters'))
            return sum(logs.mapped('distance_travelled')) / qty if qty else 0.0

        # ── utilisation: share of (vehicle|driver)-days with activity ─────
        def active_days(kind):
            def calc():
                used = defaultdict(set)
                for m in mileage():
                    if (m.distance or 0) > 0:
                        key = m.vehicle_id.id if kind == 'vehicle' else (m.driver_id.id or m.vehicle_id.driver_id.id)
                        if key:
                            used[m.date].add(key)
                for r in fuel_logs():
                    key = r.vehicle_id.id if kind == 'vehicle' else (r.driver_id.id or r.vehicle_id.driver_id.id)
                    d = fuel_day(r)
                    if key and d:
                        used[d].add(key)
                return used
            return once('used_' + kind, calc)

        def driver_pool():
            return once('drivers', lambda: set(vehicles.mapped('driver_id').ids)
                        | set(fuel_logs().mapped('driver_id').ids)
                        | set(m.driver_id.id for m in mileage() if m.driver_id))

        def util_series(kind):
            pool = len(vehicles) if kind == 'vehicle' else len(driver_pool())
            used = active_days(kind)
            return [(len(used.get(d, ())) / pool * 100.0) if pool else 0.0 for d in day_list]

        # ── work-order timelines ──────────────────────────────────────────
        def wo_open_on(w, d):
            if not w.date or w.date > d:
                return False
            if w.state in OPEN_WO_STATES:
                return True
            # Closed orders count as open until their completion date; without
            # one they are treated as closed the day they were raised.
            closed = w.completion_date or w.date
            return closed > d

        def downtime_hours():
            def calc():
                out = {}
                for v in vehicles:
                    h = self._downtime_td([v.id], start, end).total_seconds() / 3600.0
                    if h:
                        out[v.id] = h
                return out
            return once('down', calc)

        def vehicles_down_on(d):
            down = set()
            for w in wos_all():
                if wo_open_on(w, d):
                    down.add(w.vehicle_id.id)
            if d == today:
                down |= set(vehicles.filtered(lambda v: v.state != 'active').ids)
            return down

        # ── output helpers ────────────────────────────────────────────────
        def ranked(pairs, asc=False):
            pairs = [(l, v) for l, v in pairs if l and v is not None]
            pairs = sorted(pairs, key=lambda r: r[1], reverse=not asc)[:RANKED_LIMIT]
            top = max([abs(v) for _, v in pairs] or [0]) or 1
            return {'rows': [{'rank': i + 1, 'label': l, 'value': v, 'pct': round(abs(v) / top * 100, 1)}
                             for i, (l, v) in enumerate(pairs)]}

        def series(values):
            return {'labels': [d.isoformat() for d in day_list], 'values': [round(v or 0.0, 4) for v in values]}

        def by_day(records, dayfn, valfn):
            acc = defaultdict(float)
            for r in records:
                d = dayfn(r)
                if d:
                    acc[d] += valfn(r) or 0.0
            return [acc.get(d, 0.0) for d in day_list]

        def group_by(records, keyfn, valfn):
            acc = {}
            for r in records:
                k = keyfn(r)
                if k:
                    acc.setdefault(k[0], [k[1], 0.0])[1] += valfn(r) or 0.0
            return [(lbl, v) for lbl, v in acc.values()]

        veh_key = lambda r: (r.vehicle_id.id, r.vehicle_id.name)
        drv_key = lambda r: (r.driver_id.id, r.driver_id.name) if r.driver_id else None
        n_veh = len(vehicles)

        def avg(values):
            values = list(values)
            return sum(values) / len(values) if values else 0.0

        # ── KPI values (raw numbers; the client formats them) ─────────────
        def kpi_value(key):
            if key == 'fuel_consumption_rate':
                return rate_of(eff_logs()) or None
            if key == 'fuel_cost':
                return sum(fuel_logs().mapped('total_amount'))
            if key == 'fuel_cost_per_vehicle':
                return sum(fuel_logs().mapped('total_amount')) / len(active) if active else 0.0
            if key == 'fuel_quantity':
                return sum(fuel_logs().mapped('liters'))
            if key == 'avg_vehicle_age':
                ages = [today.year - v.year for v in vehicles if v.year]
                return avg(ages) if ages else None
            if key == 'vehicle_utilization_rate':
                return avg(util_series('vehicle'))
            if key == 'driver_utilization_rate':
                return avg(util_series('driver'))
            if key == 'lifetime_fleet_tco':
                return sum(lifetime_by_vehicle().values())
            if key == 'tco_per_vehicle':
                return sum(lifetime_by_vehicle().values()) / n_veh if n_veh else 0.0
            if key == 'tco_per_mile':
                km = sum(lifetime_km(v) for v in vids)
                return sum(lifetime_by_vehicle().values()) / km if km else None
            if key == 'operating_cost':
                return operating()
            if key == 'operating_cost_per_mile':
                km = total_km()
                return operating() / km if km else None
            if key == 'percent_vehicles_down':
                return len(vehicles_down_on(today)) / n_veh * 100.0 if n_veh else 0.0
            if key == 'wo_open_count':
                return len(wos_all().filtered(lambda w: w.state in OPEN_WO_STATES))
            if key == 'percent_scheduled_wos':
                w = wos_in_range()
                s = w.filtered(lambda x: x.repair_reason == 'scheduled_maintenance' or x.repair_class == 'preventive')
                return len(s) / len(w) * 100.0 if w else 0.0
            if key == 'avg_cost_per_wo':
                w = wos_in_range()
                return sum(wo_cost(x) for x in w) / len(w) if w else 0.0
            if key == 'percent_vehicles_inspected':
                done = set(Insp.search([('vehicle_id', 'in', active.ids), ('inspection_date', '>=', start),
                                        ('inspection_date', '<=', end)]).mapped('vehicle_id').ids)
                return len(done) / len(active) * 100.0 if active else 0.0
            if key == 'cumulative_downtime_hours':
                return sum(downtime_hours().values())
            return None

        # ── grid data ─────────────────────────────────────────────────────
        def grid_data(key):
            if key == 'worst_mpg_vehicles' or key == 'worst_mpg_drivers':
                keyfn = veh_key if key == 'worst_mpg_vehicles' else drv_key
                groups = {}
                for r in eff_logs():
                    k = keyfn(r)
                    if k:
                        groups.setdefault(k[0], [k[1], r.browse()])
                        groups[k[0]][1] |= r
                return ranked([(lbl, rate_of(logs)) for lbl, logs in groups.values()], asc=True)
            if key == 'fuel_cost_trend':
                return series(by_day(fuel_logs(), fuel_day, lambda r: r.total_amount))
            if key == 'highest_spend_vehicles':
                return ranked(group_by(fuel_logs(), veh_key, lambda r: r.total_amount))
            if key == 'highest_spend_drivers':
                return ranked(group_by(fuel_logs(), drv_key, lambda r: r.total_amount))
            if key == 'fuel_quantity_trend':
                return series(by_day(fuel_logs(), fuel_day, lambda r: r.liters))
            if key == 'fillup_count_vehicles':
                return ranked(group_by(fuel_logs(), veh_key, lambda r: 1))
            if key == 'fillup_count_drivers':
                return ranked(group_by(fuel_logs(), drv_key, lambda r: 1))
            if key == 'current_odometer_vehicles':
                odo = current_odo()
                return ranked([(v.name, odo.get(v.id, 0.0)) for v in vehicles if odo.get(v.id)])
            if key == 'oldest_vehicles':
                return ranked([(v.name, today.year - v.year) for v in vehicles if v.year])
            if key == 'vehicle_utilization_rate_trend':
                return series(util_series('vehicle'))
            if key == 'driver_utilization_rate_trend':
                return series(util_series('driver'))
            if key == 'lifetime_fleet_tco_trend':
                # Fleet TCO accumulated up to each day: purchase price plus every
                # cost logged on or before that day.
                base = sum(vehicles.mapped('purchase_price'))
                before = defaultdict(float)
                for r in Fuel.search([('vehicle_id', 'in', vids)]):
                    before[fuel_day(r) or start] += r.total_amount or 0.0
                for r in Service.search([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled')]):
                    before[r.service_date or start] += r.grand_total or 0.0
                for r in wos_all():
                    before[r.date or start] += wo_cost(r)
                for r in Doc.search([('vehicle_id', 'in', vids)]):
                    before[(r.create_date.date() if r.create_date else start)] += r.renewal_cost or 0.0
                running = base + sum(v for d, v in before.items() if d < start)
                vals = []
                for d in day_list:
                    running += before.get(d, 0.0)
                    vals.append(running)
                return series(vals)
            if key == 'highest_tco_vehicles':
                life = lifetime_by_vehicle()
                return ranked([(v.name, life.get(v.id, 0.0)) for v in vehicles if life.get(v.id)])
            if key == 'worst_tco_per_mile_vehicles':
                life = lifetime_by_vehicle()
                return ranked([(v.name, life[v.id] / lifetime_km(v.id)) for v in vehicles
                               if lifetime_km(v.id) and life.get(v.id)])
            if key == 'operating_cost_trend':
                vals = by_day(fuel_logs(), fuel_day, lambda r: r.total_amount)
                for i, x in enumerate(by_day(services(), lambda r: r.service_date, lambda r: r.grand_total)):
                    vals[i] += x
                for i, x in enumerate(by_day(wos_in_range(), lambda r: r.date, wo_cost)):
                    vals[i] += x
                return series(vals)
            if key == 'worst_operating_cost_per_mile':
                op, km = op_cost_by_vehicle(), km_by_vehicle()
                return ranked([(v.name, op.get(v.id, 0.0) / km[v.id]) for v in vehicles if km.get(v.id)])
            if key == 'vehicles_not_inspected_trend':
                insp = defaultdict(set)
                for r in Insp.search([('vehicle_id', 'in', active.ids), ('inspection_date', '>=', start),
                                      ('inspection_date', '<=', end)]):
                    insp[r.inspection_date].add(r.vehicle_id.id)
                return series([len(active) - len(insp.get(d, ())) for d in day_list])
            if key == 'vehicles_down_per_day':
                return series([len(vehicles_down_on(d)) for d in day_list])
            if key == 'downtime_hours_per_vehicle':
                hrs = downtime_hours()
                return ranked([(v.name, hrs[v.id]) for v in vehicles if v.id in hrs])
            if key == 'percent_vehicles_down_trend':
                return series([len(vehicles_down_on(d)) / n_veh * 100.0 if n_veh else 0.0 for d in day_list])
            if key == 'wo_open_count_trend':
                return series([sum(1 for w in wos_all() if wo_open_on(w, d)) for d in day_list])
            if key == 'percent_scheduled_wos_trend':
                vals, tot, sch = [], 0, 0
                by = defaultdict(list)
                for w in wos_in_range():
                    by[w.date].append(w)
                for d in day_list:
                    for w in by.get(d, []):
                        tot += 1
                        sch += 1 if (w.repair_reason == 'scheduled_maintenance' or w.repair_class == 'preventive') else 0
                    vals.append(sch / tot * 100.0 if tot else 0.0)
                return series(vals)
            if key == 'avg_cost_per_wo_trend':
                return series(by_day(wos_in_range(), lambda r: r.date, wo_cost))
            if key == 'cumulative_wo_count':
                counts = by_day(wos_in_range(), lambda r: r.date, lambda r: 1)
                run, vals = 0, []
                for c in counts:
                    run += c
                    vals.append(run)
                return series(vals)
            if key == 'wos_per_vehicle_per_month':
                return ranked([(lbl, c / months) for lbl, c in group_by(wos_in_range(), veh_key, lambda r: 1)])
            if key == 'labor_hours_per_technician':
                acc = {}
                for w in wos_in_range():
                    t = w.technician_id
                    if t and w.labor_cost and t.rate_per_hour:
                        acc[t.name] = acc.get(t.name, 0.0) + w.labor_cost / t.rate_per_hour
                return ranked(list(acc.items()))
            if key == 'repair_reason_breakdown':
                labels = dict(WO._fields['repair_reason'].selection)
                acc = {}
                for w in wos_in_range():
                    if w.repair_reason:
                        acc[labels[w.repair_reason]] = acc.get(labels[w.repair_reason], 0) + 1
                return {'slices': [{'label': k, 'value': v} for k, v in sorted(acc.items(), key=lambda x: -x[1])]}
            return {}

        kpis = []
        for key in _clean(kpi_ids, KPI_BY_ID, LEGACY_KPI, KPI_MAX):
            _, d, label, fmt = KPI_BY_ID[key]
            kpis.append({'id': key, 'domain': d, 'label': label, 'format': fmt,
                         'color': DOMAINS[d]['color'], 'value': kpi_value(key)})
        grid = []
        for key in _clean(grid_ids, GRID_BY_ID, LEGACY_GRID, GRID_MAX):
            _, d, label, chart, fmt = GRID_BY_ID[key]
            item = {'id': key, 'domain': d, 'category': DOMAINS[d]['label'], 'label': label, 'chart': chart,
                    'format': fmt, 'color': DOMAINS[d]['color']}
            item.update(grid_data(key))
            grid.append(item)
        return {'kpi': kpis, 'grid': grid}

    # ------------------------------------------------------------------
    # AI Insights (rule based — no external AI service)
    # ------------------------------------------------------------------

    def _insight_settings(self):
        raw = self.env['ir.config_parameter'].sudo().get_param(INSIGHTS_PARAM)
        data = {}
        if raw:
            try:
                data = json.loads(raw)
            except ValueError:
                data = {}
        return {'enabled': data.get('enabled', True), 'frequency': data.get('frequency', 'weekly'),
                'last_run': data.get('last_run')}

    @api.model
    def get_insight_settings(self):
        return self._insight_settings()

    @api.model
    def save_insight_settings(self, enabled, frequency):
        s = self._insight_settings()
        s.update({'enabled': bool(enabled),
                  'frequency': frequency if frequency in ('daily', 'weekly', 'monthly') else 'weekly'})
        self.env['ir.config_parameter'].sudo().set_param(INSIGHTS_PARAM, json.dumps(s))
        return s

    @api.model
    def get_insights(self):
        settings = self._insight_settings()
        if not settings['enabled']:
            return {'insights': [], 'settings': settings}

        today = fields.Date.today()
        fmt_d = lambda d: f'{d.day} {d.strftime("%b %Y")}' if d else '-'
        Vehicle = self.env['simply.fleet.vehicle']
        insights = []

        stalled = self.env['simply.vehicle.work.order'].search([
            ('state', 'in', OPEN_WO_STATES),
            ('date', '<=', today - timedelta(days=14))], order='date asc')
        if stalled:
            oldest = stalled[0]
            age = (today - oldest.date).days
            insights.append({
                'severity': 'critical', 'category': 'WORK ORDERS',
                'title': f'{plural(len(stalled), "work order")} stalled, oldest {age} days',
                'body': f'{plural(len(stalled), "work order")} open 14+ days. Longest: {oldest.vehicle_id.name} '
                        f'({age} days). Check for parts delays or shop capacity.',
                'lines': [], 'footer': '',
                'table': {
                    'columns': ['Days Open', 'WO Number', 'Created Date', 'Vehicle Name', 'Status'],
                    'align': ['right', 'left', 'left', 'left', 'left'],
                    'rows': [[(today - w.date).days, w.name, fmt_d(w.date), w.vehicle_id.name,
                              dict(w._fields['state'].selection).get(w.state, '')] for w in stalled],
                },
            })

        docs = self.env['simply.fleet.document'].search([('expiry_date', '<', today)], order='expiry_date asc')
        if docs:
            lines = [f'{d.vehicle_id.name} — {d.document_name_id.name or "Document"} expired '
                     f'{(today - d.expiry_date).days} days ago' for d in docs[:2]]
            if len(docs) > 2:
                lines.append(f'+{len(docs) - 2} more lapsed across {len(docs.mapped("vehicle_id"))} vehicles')
            insights.append({
                'severity': 'warning', 'category': 'REMINDERS',
                'title': f'{plural(len(docs), "vehicle renewal")} lapsed',
                'body': '', 'lines': lines,
                'footer': 'Operating without current documents risks fines and voided claims.',
                'table': {
                    'columns': ['Vehicle Name', 'Renewal Type', 'Expiry Date', 'Days Overdue'],
                    'align': ['left', 'left', 'left', 'right'],
                    'rows': [[d.vehicle_id.name, d.document_name_id.name or '', fmt_d(d.expiry_date),
                              (today - d.expiry_date).days] for d in docs],
                },
            })

        old_docs = docs.filtered(lambda d: d.expiry_date < today - timedelta(days=365))
        if old_docs:
            insights.append({
                'severity': 'info', 'category': 'REMINDERS',
                'title': f'{plural(len(old_docs), "reminder")} abandoned past a full cycle',
                'body': f'{plural(len(old_docs), "vehicle renewal")} {"is" if len(old_docs) == 1 else "are"} more than a full cycle past due, the longest '
                        f'untouched since {old_docs[0].expiry_date.strftime("%B %Y")}.',
                'lines': [],
                'footer': 'Archiving or rescheduling them would cut notification volume and let the reminders '
                          'you do act on stand out.',
                'table': {
                    'columns': ['Vehicle Name', 'Renewal Type', 'Expiry Date', 'Days Overdue'],
                    'align': ['left', 'left', 'left', 'right'],
                    'rows': [[d.vehicle_id.name, d.document_name_id.name or '', fmt_d(d.expiry_date),
                              (today - d.expiry_date).days] for d in old_docs],
                },
            })

        cutoff = fields.Datetime.now() - timedelta(days=90)
        Fuel = self.env['simply.fleet.fuel.log']
        stale = []
        for v in Vehicle.search([('state', '=', 'active')]):
            last = Fuel.search([('vehicle_id', '=', v.id)], order='datetime desc', limit=1)
            if not last or last.datetime < cutoff:
                stale.append((v, last.datetime.date() if last else None))
        if stale:
            total = Vehicle.search_count([('state', '=', 'active')])
            insights.append({
                'severity': 'info', 'category': 'DATA HEALTH',
                'title': f'Odometer readings stale on {plural(len(stale), "vehicle")}',
                'body': f'{len(stale)} of {total} active vehicles have no odometer reading in over 90 days.',
                'lines': [f'{v.name} — last read {fmt_d(d) if d else "never"}' for v, d in stale[:3]],
                'footer': '',
                'table': {
                    'columns': ['Vehicle Name', 'Last Reading'],
                    'align': ['left', 'left'],
                    'rows': [[v.name, fmt_d(d) if d else 'Never'] for v, d in stale],
                },
            })

        order = {'critical': 0, 'warning': 1, 'info': 2}
        insights.sort(key=lambda i: order[i['severity']])
        settings['last_run'] = fields.Datetime.now().isoformat()
        self.env['ir.config_parameter'].sudo().set_param(INSIGHTS_PARAM, json.dumps(settings))
        return {'insights': insights, 'settings': settings}
