import json
from datetime import timedelta, datetime, time

from odoo import models, api, fields

KPI_MAX = 5
GRID_MAX = 12
PREF_PARAM = 'simply_fleet_dashboard.layout.%s'

DEFAULT_KPI = ['fuel_cost_per_vehicle', 'fuel_rate_vehicle', 'operating_cost', 'pct_vehicles_inspected', 'lifetime_fleet_tco']
DEFAULT_GRID = ['fuel_cost_driver', 'fuel_cost_vehicle']

FUEL, UTIL, TCO, OPS, INSP, WO = (
    'Fuel & Consumption', 'Vehicle Utilization', 'Total Cost of Ownership',
    'Operating Costs', 'Inspections & Downtime', 'Work Orders',
)

# key -> (category, label, kind) ; kind 'value' renders a single number, 'ranked' renders bars.
CATALOG = {
    'fuel_cost_per_vehicle': (FUEL, 'Fuel Cost / Vehicle', 'value'),
    'fuel_rate_vehicle': (FUEL, 'Fuel Consumption Rate - Vehicle', 'value'),
    'fuel_rate_vehicle_ranked': (FUEL, 'Fuel Consumption Rate – Vehicle Ranked', 'ranked'),
    'fuel_rate_driver_ranked': (FUEL, 'Fuel Consumption Rate – Driver Ranked', 'ranked'),
    'fuel_cost': (FUEL, 'Fuel Cost', 'value'),
    'fuel_cost_vehicle': (FUEL, 'Fuel Cost per Vehicle', 'ranked'),
    'fuel_cost_driver': (FUEL, 'Fuel Cost per Driver', 'ranked'),
    'fuel_qty': (FUEL, 'Fuel Consumption – Quantity', 'value'),
    'fuel_count_vehicle': (FUEL, 'Fuel Fill-Up Count – Vehicle', 'ranked'),
    'fuel_count_driver': (FUEL, 'Fuel Fill-Up Count – Driver', 'ranked'),
    'odometer_vehicle': (UTIL, 'Current Odometer – Vehicle', 'ranked'),
    'vehicle_age': (UTIL, 'Vehicle Age – Years', 'ranked'),
    'util_day_vehicle': (UTIL, 'Utilization Rate per Day – Vehicle', 'ranked'),
    'util_day_driver': (UTIL, 'Utilization Rate per Day – Driver', 'ranked'),
    'lifetime_fleet_tco': (TCO, 'Lifetime Fleet TCO', 'value'),
    'tco_cumulative_asset': (TCO, 'Cumulative TCO per Asset', 'ranked'),
    'tco_per_util': (TCO, 'TCO per Unit of Utilization', 'value'),
    'operating_cost': (OPS, 'Operating Cost', 'value'),
    'operating_cost_per_mile': (OPS, 'Operating Cost per Mile', 'value'),
    'vehicles_not_inspected': (INSP, 'Vehicles Not Inspected', 'value'),
    'pct_vehicles_inspected': (INSP, '% Vehicles Inspected', 'value'),
    'vehicles_down': (INSP, 'Number of Vehicles Down', 'value'),
    'downtime_hours_vehicle': (INSP, 'Downtime Hours per Vehicle', 'ranked'),
    'pct_vehicles_down': (WO, '% Vehicles Down', 'value'),
    'open_work_orders': (WO, 'Open Work Orders', 'value'),
    'pct_scheduled_wo': (WO, '% Scheduled WOs', 'value'),
    'wo_cost': (WO, 'Total WO Cost', 'value'),
    'wo_count': (WO, 'Cumulative WO Count', 'value'),
    'wo_per_vehicle_month': (WO, 'WOs per Vehicle per Month', 'value'),
    'wo_labor_technician': (WO, 'Labor Hours per Technician', 'ranked'),
    'wo_rfr': (WO, 'Reason for Repair (RFR)', 'ranked'),
}

# Shown in the Customize drawer's Add Metrics list — original shows the KPI-only
# metrics only in the KPI bar, so hide them from the grid catalog headings.
CATEGORY_ORDER = [FUEL, UTIL, TCO, OPS, INSP, WO]


def fmt_money(v):
    v = v or 0.0
    a = abs(v)
    if a >= 1e7:
        s = f'{v / 1e7:.1f}'.rstrip('0').rstrip('.') + 'Cr'
    elif a >= 1e5:
        s = f'{v / 1e5:.1f}'.rstrip('0').rstrip('.') + 'L'
    else:
        s = f'{v:,.2f}'
    return '₹' + s


def plural(n, one, many=None):
    return f'{n} {one if n == 1 else (many or one + "s")}'


def fmt_num(v, suffix=''):
    return f'{v:,.2f}'.rstrip('0').rstrip('.') + suffix if v % 1 else f'{int(v):,}{suffix}'


class SimplyFleetDashboardMetrics(models.AbstractModel):
    _inherit = 'simply.fleet.dashboard'

    # ------------------------------------------------------------------
    # Layout preferences (per user)
    # ------------------------------------------------------------------

    @api.model
    def get_layout(self):
        raw = self.env['ir.config_parameter'].sudo().get_param(PREF_PARAM % self.env.uid)
        kpi, grid = DEFAULT_KPI, DEFAULT_GRID
        if raw:
            try:
                data = json.loads(raw)
                kpi = [k for k in data.get('kpi', []) if k in CATALOG][:KPI_MAX]
                grid = [k for k in data.get('grid', []) if k in CATALOG][:GRID_MAX]
            except ValueError:
                pass
        return {'kpi': kpi, 'grid': grid}

    @api.model
    def save_layout(self, kpi, grid):
        kpi = [k for k in kpi if k in CATALOG][:KPI_MAX]
        grid = [k for k in grid if k in CATALOG][:GRID_MAX]
        self.env['ir.config_parameter'].sudo().set_param(
            PREF_PARAM % self.env.uid, json.dumps({'kpi': kpi, 'grid': grid}))
        return {'kpi': kpi, 'grid': grid}

    @api.model
    def get_catalog(self):
        cats = {c: [] for c in CATEGORY_ORDER}
        for key, (cat, label, kind) in CATALOG.items():
            cats[cat].append({'key': key, 'label': label, 'kind': kind})
        return [{'name': c, 'metrics': cats[c]} for c in CATEGORY_ORDER]

    # ------------------------------------------------------------------
    # Metric values
    # ------------------------------------------------------------------

    @api.model
    def get_metrics(self, keys, date_filter='last_90_days', group_id=0, vehicle_id=0,
                    custom_from=False, custom_to=False):
        start, end = self._get_date_range(date_filter, custom_from, custom_to)
        today = fields.Date.today()
        Vehicle = self.env['simply.fleet.vehicle']
        domain = []
        if group_id:
            domain.append(('group_id', '=', int(group_id)))
        if vehicle_id:
            domain.append(('id', '=', int(vehicle_id)))
        vehicles = Vehicle.search(domain)
        active = vehicles.filtered(lambda v: v.state == 'active')
        vids = vehicles.ids
        days = max((end - start).days, 1) if start else 365
        months = max(days / 30.0, 1.0)

        def dated(base, field):
            d = list(base)
            if start:
                d.append((field, '>=', start))
            d.append((field, '<=', end))
            return d

        Fuel = self.env['simply.fleet.fuel.log']
        Service = self.env['simply.fleet.vehicle.service']
        WO = self.env['simply.vehicle.work.order']
        Doc = self.env['simply.fleet.document']
        Insp = self.env['simply.fleet.vehicle.inspection']
        Line = self._model('simply.fleet.logbook.line')

        cache = {}

        def once(name, fn):
            if name not in cache:
                cache[name] = fn()
            return cache[name]

        def fuel_logs():
            return once('fuel', lambda: Fuel.search(dated([('vehicle_id', 'in', vids)], 'datetime')))

        def wos():
            return once('wo', lambda: WO.search(dated([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled')], 'date')))

        def service_cost():
            return once('svc', lambda: sum(Service.search(
                dated([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled')], 'service_date')).mapped('grand_total')))

        def km_by_vehicle():
            def calc():
                out = {}
                if Line is not None:
                    for ln in Line.search(dated([('logbook_id.vehicle_id', 'in', vids)], 'date')):
                        vid = ln.logbook_id.vehicle_id.id
                        out[vid] = out.get(vid, 0.0) + ln.total_km
                return out
            return once('km', calc)

        def total_km():
            return sum(km_by_vehicle().values())

        def operating():
            return once('op', lambda: sum(fuel_logs().mapped('total_amount')) + service_cost() + sum(wos().mapped('total_cost')))

        def lifetime_by_vehicle():
            def calc():
                out = {v.id: v.purchase_price or 0.0 for v in vehicles}
                for r in Fuel.search([('vehicle_id', 'in', vids)]):
                    out[r.vehicle_id.id] += r.total_amount
                for r in Service.search([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled')]):
                    out[r.vehicle_id.id] += r.grand_total
                for r in WO.search([('vehicle_id', 'in', vids), ('state', '!=', 'cancelled')]):
                    out[r.vehicle_id.id] += r.total_cost
                for r in Doc.search([('vehicle_id', 'in', vids)]):
                    out[r.vehicle_id.id] += r.renewal_cost
                return out
            return once('life', calc)

        def inspected_ids():
            return once('insp', lambda: set(Insp.search(
                dated([('vehicle_id', 'in', vids)], 'inspection_date')).mapped('vehicle_id').ids))

        def group_logs(keyfn, valfn, agg='sum'):
            buckets = {}
            for r in fuel_logs():
                k = keyfn(r)
                if not k:
                    continue
                buckets.setdefault(k[0], [k[1], []])[1].append(valfn(r))
            rows = []
            for _, (label, vals) in buckets.items():
                vals = [x for x in vals if x or agg == 'sum']
                if not vals:
                    continue
                rows.append((label, sum(vals) if agg == 'sum' else sum(vals) / len(vals)))
            return rows

        def ranked(rows, fmt, asc=False):
            rows = sorted(rows, key=lambda r: r[1], reverse=not asc)[:10]
            top = max([abs(r[1]) for r in rows] or [0]) or 1
            return {'rows': [{'rank': i + 1, 'label': l, 'value': fmt(v), 'pct': round(abs(v) / top * 100, 1)}
                             for i, (l, v) in enumerate(rows)]}

        veh_key = lambda r: (r.vehicle_id.id, r.vehicle_id.name)
        drv_key = lambda r: (r.driver_id.id, r.driver_id.name) if r.driver_id else None
        money = fmt_money
        n_active = len(active) or 0

        def eff_logs(logs=None):
            # Rows that report an efficiency (same rows the Fill-ups list shows one for).
            return (logs if logs is not None else fuel_logs()).filtered(lambda l: l.mileage > 0)

        def rate_of(logs):
            # Fleet efficiency = total distance / total quantity over the rows with an
            # efficiency — the same formula as the Fill-ups "Avg Efficiency" figure.
            qty = sum(logs.mapped('liters'))
            return sum(logs.mapped('distance_travelled')) / qty if qty else 0.0

        def avg_rate():
            return rate_of(eff_logs())

        def group_rate(keyfn):
            groups = {}
            for r in eff_logs():
                k = keyfn(r)
                if k:
                    groups.setdefault(k[0], [k[1], r.browse()])
                    groups[k[0]][1] |= r
            return [(label, rate_of(logs)) for label, logs in groups.values() if logs]

        def open_wo():
            return WO.search_count([('vehicle_id', 'in', vids), ('state', 'in', ['draft', 'confirmed', 'in_progress', 'paused'])])

        def odo(v):
            return v.odometer if 'odometer' in v._fields else v.initial_odometer

        def compute(key):
            if key == 'fuel_cost_per_vehicle':
                return {'value': money(sum(fuel_logs().mapped('total_amount')) / n_active) if n_active else '—'}
            if key == 'fuel_rate_vehicle':
                r = avg_rate()
                return {'value': f'{r:,.2f} km/L' if r else '—'}
            if key == 'fuel_rate_vehicle_ranked':
                return ranked(group_rate(veh_key), lambda v: f'{v:.2f} km/L')
            if key == 'fuel_rate_driver_ranked':
                return ranked(group_rate(drv_key), lambda v: f'{v:.2f} km/L')
            if key == 'fuel_cost':
                return {'value': money(sum(fuel_logs().mapped('total_amount')))}
            if key == 'fuel_cost_vehicle':
                return ranked(group_logs(veh_key, lambda r: r.total_amount), money)
            if key == 'fuel_cost_driver':
                return ranked(group_logs(drv_key, lambda r: r.total_amount), money)
            if key == 'fuel_qty':
                return {'value': fmt_num(sum(fuel_logs().mapped('liters')), ' L')}
            if key == 'fuel_count_vehicle':
                return ranked(group_logs(veh_key, lambda r: 1), lambda v: str(int(v)))
            if key == 'fuel_count_driver':
                return ranked(group_logs(drv_key, lambda r: 1), lambda v: str(int(v)))
            if key == 'odometer_vehicle':
                return ranked([(v.name, odo(v)) for v in vehicles if odo(v)], lambda v: f'{v:,.0f} km')
            if key == 'vehicle_age':
                yr = today.year
                return ranked([(v.name, yr - v.year) for v in vehicles if v.year], lambda v: f'{int(v)} yrs')
            if key == 'util_day_vehicle':
                return ranked([(v.name, km / days) for v in vehicles
                               for km in [km_by_vehicle().get(v.id, 0.0)] if km], lambda v: f'{v:.1f} km/day')
            if key == 'util_day_driver':
                acc = {}
                for v in vehicles:
                    km = km_by_vehicle().get(v.id, 0.0)
                    if v.driver_id and km:
                        acc[v.driver_id.name] = acc.get(v.driver_id.name, 0.0) + km / days
                return ranked(list(acc.items()), lambda v: f'{v:.1f} km/day')
            if key == 'lifetime_fleet_tco':
                return {'value': money(sum(lifetime_by_vehicle().values()))}
            if key == 'tco_cumulative_asset':
                names = {v.id: v.name for v in vehicles}
                return ranked([(names[i], c) for i, c in lifetime_by_vehicle().items() if c], money)
            if key == 'tco_per_util':
                tot = sum(lifetime_by_vehicle().values())
                km = total_km()
                return {'value': money(tot / km) + '/km' if km else '—'}
            if key == 'operating_cost':
                return {'value': money(operating())}
            if key == 'operating_cost_per_mile':
                km = total_km()
                return {'value': money(operating() / (km * 0.621371)) if km else '—'}
            if key == 'vehicles_not_inspected':
                return {'value': str(len(active.filtered(lambda v: v.id not in inspected_ids())))}
            if key == 'pct_vehicles_inspected':
                done = len([v for v in active if v.id in inspected_ids()])
                return {'value': f'{done / n_active * 100:.2f}%' if n_active else '0.00%'}
            if key == 'vehicles_down':
                return {'value': str(len(vehicles.filtered(lambda v: v.state != 'active')))}
            if key == 'downtime_hours_vehicle':
                rows = []
                for v in vehicles:
                    h = self._downtime_td([v.id], start, end).total_seconds() / 3600
                    if h:
                        rows.append((v.name, h))
                return ranked(rows, lambda v: f'{v:.1f} h')
            if key == 'pct_vehicles_down':
                return {'value': f'{len(vehicles.filtered(lambda v: v.state != "active")) / len(vehicles) * 100:.2f}%' if vehicles else '0.00%'}
            if key == 'open_work_orders':
                return {'value': str(open_wo())}
            if key == 'pct_scheduled_wo':
                w = wos()
                sched = w.filtered(lambda x: x.repair_reason == 'scheduled_maintenance' or x.repair_class == 'preventive')
                return {'value': f'{len(sched) / len(w) * 100:.2f}%' if w else '0.00%'}
            if key == 'wo_cost':
                return {'value': money(sum(wos().mapped('total_cost')))}
            if key == 'wo_count':
                return {'value': str(len(wos()))}
            if key == 'wo_per_vehicle_month':
                return {'value': f'{len(wos()) / len(vehicles) / months:.2f}' if vehicles else '0'}
            if key == 'wo_labor_technician':
                acc = {}
                for w in wos():
                    if w.technician_id and w.labor_cost:
                        acc[w.technician_id.name] = acc.get(w.technician_id.name, 0.0) + w.labor_cost
                return ranked(list(acc.items()), money)
            if key == 'wo_rfr':
                labels = dict(WO._fields['repair_reason'].selection)
                acc = {}
                for w in wos():
                    if w.repair_reason:
                        acc[labels[w.repair_reason]] = acc.get(labels[w.repair_reason], 0) + 1
                return ranked(list(acc.items()), lambda v: str(int(v)))
            return {'value': '—'}

        out = []
        for key in keys:
            if key not in CATALOG:
                continue
            cat, label, kind = CATALOG[key]
            res = compute(key)
            out.append({'key': key, 'category': cat, 'label': label, 'kind': kind,
                        'value': res.get('value'), 'rows': res.get('rows', [])})
        return out

    # ------------------------------------------------------------------
    # AI Insights (rule based — no external AI service)
    # ------------------------------------------------------------------

    @api.model
    def get_insights(self):
        today = fields.Date.today()
        Vehicle = self.env['simply.fleet.vehicle']
        insights = []

        stalled = self.env['simply.vehicle.work.order'].search([
            ('state', 'in', ['draft', 'confirmed', 'in_progress', 'paused']),
            ('date', '<=', today - timedelta(days=14))], order='date asc')
        if stalled:
            oldest = stalled[0]
            age = (today - oldest.date).days
            insights.append({
                'severity': 'critical', 'category': 'WORK ORDERS',
                'title': f'{plural(len(stalled), "work order")} stalled, oldest {age} days',
                'body': f'{plural(len(stalled), "work order")} open 14+ days. Longest: {oldest.vehicle_id.name} ({age} days). '
                        'Check for parts delays or shop capacity.',
                'lines': [], 'model': 'simply.vehicle.work.order', 'ids': stalled.ids,
                'label': 'Work Orders',
            })

        docs = self.env['simply.fleet.document'].search([('expiry_date', '<', today), ('active', '=', True)], order='expiry_date asc')
        if docs:
            lines = [f'{d.vehicle_id.name} — {d.name} expired {(today - d.expiry_date).days} days ago' for d in docs[:2]]
            if len(docs) > 2:
                lines.append(f'+{len(docs) - 2} more lapsed across {len(docs.mapped("vehicle_id")) } vehicles')
            insights.append({
                'severity': 'warning', 'category': 'REMINDERS',
                'title': f'{plural(len(docs), "vehicle renewal document")} overdue',
                'body': 'Operating without current documents risks fines and voided claims.',
                'lines': lines, 'model': 'simply.fleet.document', 'ids': docs.ids,
                'label': 'Vehicle Renewals',
            })

        old = today - timedelta(days=365)
        old_docs = docs.filtered(lambda d: d.expiry_date < old)
        if old_docs:
            insights.append({
                'severity': 'info', 'category': 'REMINDERS',
                'title': f'{plural(len(old_docs), "reminder")} past due, ripe for cleanup',
                'body': f'{plural(len(old_docs), "vehicle renewal")} past due by more than a year. Archiving or '
                        'rescheduling them would cut notification volume.',
                'lines': [], 'model': 'simply.fleet.document', 'ids': old_docs.ids,
                'label': 'Vehicle Renewals',
            })

        cutoff = fields.Datetime.now() - timedelta(days=90)
        Fuel = self.env['simply.fleet.fuel.log']
        stale = []
        for v in Vehicle.search([('state', '=', 'active')]):
            last = Fuel.search([('vehicle_id', '=', v.id)], order='datetime desc', limit=1)
            if not last or last.datetime < cutoff:
                stale.append((v, last.datetime.strftime('%d %B %Y') if last else 'never'))
        if stale:
            total = Vehicle.search_count([('state', '=', 'active')])
            insights.append({
                'severity': 'info', 'category': 'DATA_HEALTH',
                'title': f'Odometer readings stale on {plural(len(stale), "vehicle")}',
                'body': f'{len(stale)} of {total} active vehicles have no odometer reading in over 90 days.',
                'lines': [f'{v.name} — last read {d}' for v, d in stale[:3]],
                'model': 'simply.fleet.vehicle', 'ids': [v.id for v, _ in stale], 'label': 'Vehicles',
            })

        order = {'critical': 0, 'warning': 1, 'info': 2}
        insights.sort(key=lambda i: order[i['severity']])
        return {'insights': insights, 'last_run': fields.Datetime.now().strftime('%Y-%m-%d %H:%M')}
