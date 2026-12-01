from odoo import models, api, fields
from datetime import timedelta, datetime, time


class SimplyFleetDashboard(models.AbstractModel):
    _name = 'simply.fleet.dashboard'
    _description = 'Fleet Dashboard API'

    # ---------------------------------------------------------------
    # Helpers
    # ---------------------------------------------------------------

    def _get_date_range(self, date_filter, custom_from=False, custom_to=False):
        today = fields.Date.today()
        if date_filter == 'today':
            return today, today
        if date_filter == 'yesterday':
            yesterday = today - timedelta(days=1)
            return yesterday, yesterday
        if date_filter == 'last_7_days':
            return today - timedelta(days=7), today
        if date_filter == 'last_30_days':
            return today - timedelta(days=30), today
        if date_filter == 'last_90_days':
            return today - timedelta(days=90), today
        if date_filter == 'this_month':
            return today.replace(day=1), today
        if date_filter == 'this_year':
            return today.replace(month=1, day=1), today
        if date_filter == 'all_time':
            return False, today
        if date_filter == 'custom':
            start = fields.Date.to_date(custom_from) if custom_from else today - timedelta(days=90)
            end = fields.Date.to_date(custom_to) if custom_to else today
            return start, end
        return today - timedelta(days=90), today

    def _granularity(self, start_date, end_date):
        if not start_date:
            return 'month'
        return 'day' if (end_date - start_date).days <= 31 else 'month'

    def _merge_series(self, *series_list):
        totals = {}
        order = []
        for series in series_list:
            for label, value in series:
                if label not in totals:
                    totals[label] = 0.0
                    order.append(label)
                totals[label] += value or 0.0
        return {'labels': order, 'data': [totals[l] for l in order]}

    def _read_group_series(self, model, domain, sum_field, date_field, granularity):
        rows = self.env[model].read_group(domain, [f'{sum_field}:sum'], [f'{date_field}:{granularity}'])
        key = f'{date_field}:{granularity}'
        return [(r[key], r[sum_field] or 0.0) for r in rows if r[key]]

    def _model(self, model_name):
        if model_name not in self.env.registry.models:
            return None
        return self.env[model_name]

    def _status_row(self, asset_name, task_name, due_date, vehicle_id=False):
        today = fields.Date.today()
        days = (due_date - today).days if due_date else 0
        return {
            'asset': asset_name,
            'task': task_name,
            'due_on': due_date.strftime('%b %d, %Y') if due_date else '-',
            'days': days,
            'overdue': days < 0,
            'status_text': f'Overdue by {abs(days)} days' if days < 0 else f'Due in {days} days',
            'vehicle_id': vehicle_id,
        }

    def _format_timedelta(self, td):
        total_seconds = int(td.total_seconds())
        if total_seconds <= 0:
            return '-'
        days, rem = divmod(total_seconds, 86400)
        hours, rem = divmod(rem, 3600)
        minutes = rem // 60
        parts = []
        if days:
            parts.append(f'{days}d')
        if hours or days:
            parts.append(f'{hours}h')
        parts.append(f'{minutes}m')
        return ' '.join(parts)

    def _compute_vehicle_downtime(self, vehicle_ids, start_date, end_date):
        if not vehicle_ids:
            return '-'
        return self._format_timedelta(self._downtime_td(vehicle_ids, start_date, end_date))

    def _downtime_td(self, vehicle_ids, start_date, end_date):
        """Total time vehicles in `vehicle_ids` spent in a non-'active'
        state (maintenance/inactive) during [start_date, end_date], derived
        from the state field's mail.thread tracking history (chatter log) —
        there's no separate downtime-tracking model, so this reconstructs
        it from the audit trail Odoo already keeps for tracked fields.
        Vehicles whose state has never changed simply contribute 0, since
        there's no history to reconstruct downtime from before tracking
        started. """
        if not vehicle_ids:
            return timedelta()

        window_end = datetime.combine(end_date, time.max) if end_date else fields.Datetime.now()
        window_end = min(window_end, fields.Datetime.now())

        label_to_state = {'Active': 'active', 'In Maintenance': 'maintenance', 'Inactive': 'inactive'}
        # sudo reason: mail.tracking.value is readable by the system group only, so a plain
        # Simply Fleet user opening the dashboard got an Access Error. The read is limited to
        # the 'state' field of vehicles in `vehicle_ids` (already restricted to vehicles the
        # caller can see) and only timestamps / state values are used.
        tracking = self.env['mail.tracking.value'].sudo().search([
            ('mail_message_id.model', '=', 'simply.fleet.vehicle'),
            ('mail_message_id.res_id', 'in', vehicle_ids),
            ('field_id.name', '=', 'state'),
        ])
        events_by_vehicle = {}
        for tv in tracking:
            vid = tv.mail_message_id.res_id
            events_by_vehicle.setdefault(vid, []).append((tv.mail_message_id.create_date, tv.new_value_char))

        total_downtime = timedelta()
        for v in self.env['simply.fleet.vehicle'].browse(vehicle_ids):
            events = sorted(events_by_vehicle.get(v.id, []), key=lambda e: e[0])
            if not events:
                continue  # no tracked history for this vehicle — nothing to reconstruct

            window_start = datetime.combine(start_date, time.min) if start_date else fields.Datetime.to_datetime(v.create_date)
            window_start = max(window_start, fields.Datetime.to_datetime(v.create_date))
            if window_start >= window_end:
                continue

            current_state = 'active'
            idx = 0
            for dt, label in events:
                if dt <= window_start:
                    current_state = label_to_state.get(label, current_state)
                    idx += 1
                else:
                    break

            cursor = window_start
            for dt, label in events[idx:]:
                if dt >= window_end:
                    break
                if current_state in ('maintenance', 'inactive') and dt > cursor:
                    total_downtime += (dt - cursor)
                cursor = dt
                current_state = label_to_state.get(label, current_state)
            if cursor < window_end and current_state in ('maintenance', 'inactive'):
                total_downtime += (window_end - cursor)

        return total_downtime

    # ---------------------------------------------------------------
    # Main entry point
    # ---------------------------------------------------------------

    @api.model
    def get_dashboard_data(self, date_filter='last_90_days', group_id=0, vehicle_id=0, custom_from=False, custom_to=False):
        start_date, end_date = self._get_date_range(date_filter, custom_from, custom_to)
        granularity = self._granularity(start_date, end_date)
        today = fields.Date.today()

        # --- Scope: groups / vehicles ---
        groups = self.env['simply.fleet.vehicle.group'].search([])
        vehicle_domain = []
        if group_id:
            vehicle_domain.append(('group_id', '=', int(group_id)))
        vehicles_in_scope = self.env['simply.fleet.vehicle'].search(vehicle_domain)
        all_vehicle_list = [{
            'id': v.id,
            'name': v.name,
            'state': v.state,
            'type_name': v.vehicle_type_id.name or '-',
        } for v in vehicles_in_scope]

        equipment_domain = list(vehicle_domain)  # group_id filter applies the same way
        all_equipment_list = [{
            'id': e.id,
            'name': e.name,
            'state': e.state,
            'type_name': e.equipment_type_id.name or '-',
        } for e in self.env['simply.fleet.equipment'].search(equipment_domain)]

        if vehicle_id:
            vehicles_in_scope = vehicles_in_scope.filtered(lambda v: v.id == int(vehicle_id))
        vehicle_ids = vehicles_in_scope.ids

        # Maintenance Reminders / Vehicle Renewals should match their own
        # dedicated list pages, which don't hide records just because the
        # linked vehicle happens to be archived — so widen the vehicle scope
        # for those two widgets only (cost/KPI totals above intentionally
        # stay archived-vehicle-free).
        vehicles_in_scope_all = self.env['simply.fleet.vehicle'].with_context(active_test=False).search(vehicle_domain)
        if vehicle_id:
            vehicles_in_scope_all = vehicles_in_scope_all.filtered(lambda v: v.id == int(vehicle_id))
        vehicle_ids_all = vehicles_in_scope_all.ids

        Fuel = self.env['simply.fleet.fuel.log']
        Service = self.env['simply.fleet.vehicle.service']
        WorkOrder = self.env['simply.vehicle.work.order']
        Document = self.env['simply.fleet.document']
        Battery = self.env['simply.fleet.battery']
        BatteryMaint = self.env['simply.fleet.battery.maintenance']
        MaintReminder = self.env['simply.fleet.maintenance.reminder']
        Issue = self.env['simply.fleet.issue']
        LogbookLine = self._model('simply.fleet.logbook.line')
        Inspection = self.env['simply.fleet.vehicle.inspection']

        def dated_domain(base_domain, date_field):
            d = list(base_domain)
            if start_date:
                d.append((date_field, '>=', start_date))
            return d

        # --- Cost aggregation ---
        def costs(use_range):
            fuel_d = [('vehicle_id', 'in', vehicle_ids)]
            service_d = [('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')]
            wo_d = [('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')]
            doc_d = [('vehicle_id', 'in', vehicle_ids)]
            if use_range:
                fuel_d = dated_domain(fuel_d, 'datetime')
                service_d = dated_domain(service_d, 'service_date')
                wo_d = dated_domain(wo_d, 'date')
                doc_d = dated_domain(doc_d, 'last_renewal_date')
            fuel_cost = sum(Fuel.search(fuel_d).mapped('total_amount'))
            service_cost = sum(Service.search(service_d).mapped('grand_total'))
            wo_cost = sum(WorkOrder.search(wo_d).mapped('total_cost'))
            renewal_cost = sum(Document.search(doc_d).mapped('renewal_cost'))
            return fuel_cost, service_cost, wo_cost, renewal_cost

        life_fuel, life_service, life_wo, life_renewal = costs(False)
        total_cost_ownership = life_fuel + life_service + life_wo + life_renewal

        range_fuel, range_service, range_wo, range_renewal = costs(True)
        total_expense = range_fuel + range_service + range_wo + range_renewal

        # --- Distance driven in range (for cost/km) ---
        if LogbookLine is not None:
            logbook_line_domain = dated_domain(
                [('logbook_id.vehicle_id', 'in', vehicle_ids)], 'date'
            )
            logbook_lines = LogbookLine.search(logbook_line_domain)
            total_km_range = sum(logbook_lines.mapped('total_km'))
            total_trips_range = sum(logbook_lines.mapped('total_trip')) or len(logbook_lines)
        else:
            total_km_range = 0.0
            total_trips_range = 0

        if start_date:
            days_in_range = max((end_date - start_date).days, 1)
        else:
            create_dates = [d.date() for d in vehicles_in_scope.mapped('create_date') if d]
            days_in_range = max((end_date - min(create_dates)).days, 1) if create_dates else 1

        def per_km(value):
            return round(value / total_km_range, 2) if total_km_range else 0.0

        def per_day(value):
            return round(value / days_in_range, 2) if days_in_range else 0.0

        # --- KPIs ---
        assets_out_of_service = len(vehicles_in_scope.filtered(lambda v: v.state != 'active'))

        open_work_orders = WorkOrder.search_count([
            ('vehicle_id', 'in', vehicle_ids),
            ('state', 'in', ['draft', 'confirmed', 'in_progress']),
        ])

        open_issues_count = Issue.search_count([
            ('vehicle_id', 'in', vehicle_ids),
            ('status', '!=', 'closed'),
        ])

        # --- Maintenance Reminders (dedicated reminders + battery + service) ---
        maintenance_rows = []
        for reminder in MaintReminder.search([('vehicle_id', 'in', vehicle_ids_all), ('active', '=', True), ('due_date', '!=', False)]):
            maintenance_rows.append(self._status_row(reminder.vehicle_id.name, reminder.task_id.name or 'Maintenance', reminder.due_date, reminder.vehicle_id.id))
        for battery in Battery.search([('vehicle_id', 'in', vehicle_ids), ('expiry_date', '!=', False), ('active', '=', True)]):
            maintenance_rows.append(self._status_row(battery.vehicle_id.name, f'Battery Replacement - {battery.name}', battery.expiry_date, battery.vehicle_id.id))
        for bm in BatteryMaint.search([('battery_id.vehicle_id', 'in', vehicle_ids), ('next_maintenance_date', '!=', False)]):
            maintenance_rows.append(self._status_row(bm.battery_id.vehicle_id.name, dict(bm._fields['maintenance_type'].selection).get(bm.maintenance_type, 'Maintenance'), bm.next_maintenance_date, bm.battery_id.vehicle_id.id))
        for service in Service.search([('vehicle_id', 'in', vehicle_ids), ('state', '=', 'scheduled'), ('next_service_date', '!=', False)]):
            maintenance_rows.append(self._status_row(service.vehicle_id.name, service.service_task_display or 'Service Due', service.next_service_date, service.vehicle_id.id))

        maintenance_overdue = sorted([r for r in maintenance_rows if r['overdue']], key=lambda r: r['days'])
        maintenance_due_soon = sorted([r for r in maintenance_rows if not r['overdue']], key=lambda r: r['days'])

        # --- Vehicle Renewals (documents) ---
        renewal_rows = []
        for doc in Document.search([('vehicle_id', 'in', vehicle_ids_all), ('active', '=', True), ('expiry_date', '!=', False)]):
            renewal_rows.append(self._status_row(doc.vehicle_id.name, doc.name or 'Document', doc.expiry_date, doc.vehicle_id.id))

        renewal_overdue = sorted([r for r in renewal_rows if r['overdue']], key=lambda r: r['days'])
        renewal_due_soon = sorted([r for r in renewal_rows if not r['overdue'] and r['days'] <= 30], key=lambda r: r['days'])

        # --- Missed Inspections Today ---
        inspected_today_vehicle_ids = set(Inspection.search([
            ('vehicle_id', 'in', vehicle_ids),
            ('inspection_date', '=', today),
        ]).mapped('vehicle_id.id'))
        active_vehicles = vehicles_in_scope.filtered(lambda v: v.state == 'active')
        missed_vehicles = active_vehicles.filtered(lambda v: v.id not in inspected_today_vehicle_ids)
        missed_inspections = {
            'total_active': len(active_vehicles),
            'missed_count': len(missed_vehicles),
            'rows': [{
                'vehicle': v.name,
                'driver': v.driver_id.name if v.driver_id else 'Not Assigned',
            } for v in missed_vehicles],
        }

        # --- Per-vehicle breakdown (used when Cost/Km or Cost/Day row is selected) ---
        km_by_vehicle = {}
        if LogbookLine is not None:
            for line in LogbookLine.search(dated_domain([('logbook_id.vehicle_id', 'in', vehicle_ids)], 'date')):
                vid = line.logbook_id.vehicle_id.id
                km_by_vehicle[vid] = km_by_vehicle.get(vid, 0.0) + line.total_km

        def vehicle_breakdown(use_fuel=True, use_service=True, use_wo=True):
            cost_by_vehicle = {}
            count_by_vehicle = {}

            def bump(vid, cost):
                cost_by_vehicle[vid] = cost_by_vehicle.get(vid, 0.0) + cost
                count_by_vehicle[vid] = count_by_vehicle.get(vid, 0) + 1

            if use_fuel:
                for rec in Fuel.search(dated_domain([('vehicle_id', 'in', vehicle_ids)], 'datetime')):
                    bump(rec.vehicle_id.id, rec.total_amount)
            if use_service:
                for rec in Service.search(dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'service_date')):
                    bump(rec.vehicle_id.id, rec.grand_total)
            if use_wo:
                for rec in WorkOrder.search(dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'date')):
                    bump(rec.vehicle_id.id, rec.total_cost)
            rows = []
            for v in vehicles_in_scope:
                cost = cost_by_vehicle.get(v.id, 0.0)
                if not cost:
                    continue
                km = km_by_vehicle.get(v.id, 0.0)
                rows.append({
                    'name': v.name,
                    'cost': round(cost, 2),
                    'cost_per_km': round(cost / km, 2) if km else 0.0,
                    'cost_per_day': round(cost / days_in_range, 2) if days_in_range else 0.0,
                    'count': count_by_vehicle.get(v.id, 0),
                })
            rows.sort(key=lambda r: -r['cost'])
            return rows[:10]

        # --- Fuel-specific metrics (Fuel Stats tab) ---
        def fuel_metrics():
            logs = Fuel.search(dated_domain([('vehicle_id', 'in', vehicle_ids)], 'datetime'))
            total_cost = sum(logs.mapped('total_amount'))
            total_liters = sum(logs.mapped('liters'))
            total_count = len(logs)
            mileage_logs = logs.filtered(lambda l: l.mileage > 0)
            dist_logs = logs.filtered(lambda l: l.distance_travelled > 0)

            fleet = {
                'fuel_efficiency': round(sum(mileage_logs.mapped('distance_travelled')) / sum(mileage_logs.mapped('liters')), 2) if mileage_logs and sum(mileage_logs.mapped('liters')) else 0.0,
                'avg_price': round(total_cost / total_liters, 2) if total_liters else 0.0,
                'cost_per_fillup': round(total_cost / total_count, 2) if total_count else 0.0,
                'total_fillups': total_count,
                'qty_per_fillup': round(total_liters / total_count, 2) if total_count else 0.0,
                'dist_between_fillups': round(sum(dist_logs.mapped('distance_travelled')) / len(dist_logs), 2) if dist_logs else 0.0,
            }

            by_vehicle = {}
            for log in logs:
                vid = log.vehicle_id.id
                d = by_vehicle.setdefault(vid, {
                    'name': log.vehicle_id.name, 'cost': 0.0, 'liters': 0.0, 'count': 0,
                    'mileage_sum': 0.0, 'mileage_n': 0, 'dist_sum': 0.0, 'dist_n': 0,
                })
                d['cost'] += log.total_amount
                d['liters'] += log.liters
                d['count'] += 1
                if log.mileage > 0:
                    d['mileage_sum'] += log.mileage
                    d['mileage_n'] += 1
                if log.distance_travelled > 0:
                    d['dist_sum'] += log.distance_travelled
                    d['dist_n'] += 1

            rows = []
            for vid, d in by_vehicle.items():
                km = km_by_vehicle.get(vid, 0.0)
                rows.append({
                    'name': d['name'],
                    'cost': round(d['cost'], 2),
                    'cost_per_km': round(d['cost'] / km, 2) if km else 0.0,
                    'cost_per_day': round(d['cost'] / days_in_range, 2) if days_in_range else 0.0,
                    'fuel_efficiency': round(d['mileage_sum'] / d['mileage_n'], 2) if d['mileage_n'] else 0.0,
                    'cost_per_fillup': round(d['cost'] / d['count'], 2) if d['count'] else 0.0,
                    'avg_price': round(d['cost'] / d['liters'], 2) if d['liters'] else 0.0,
                    'total_fillups': d['count'],
                    'qty_per_fillup': round(d['liters'] / d['count'], 2) if d['count'] else 0.0,
                    'dist_between_fillups': round(d['dist_sum'] / d['dist_n'], 2) if d['dist_n'] else 0.0,
                })
            rows.sort(key=lambda r: -r['cost'])
            return fleet, rows[:10]

        # --- Stats tabs (mini list + time series) ---
        def tab(cost_value, series, breakdown=None):
            payload = {
                'total_cost': round(cost_value, 2),
                'cost_per_km': per_km(cost_value),
                'cost_per_day': per_day(cost_value),
                'series': series,
                'vehicle_breakdown': breakdown or [],
            }
            return payload

        total_series = self._merge_series(
            self._read_group_series('simply.fleet.fuel.log', dated_domain([('vehicle_id', 'in', vehicle_ids)], 'datetime'), 'total_amount', 'datetime', granularity),
            self._read_group_series('simply.fleet.vehicle.service', dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'service_date'), 'grand_total', 'service_date', granularity),
            self._read_group_series('simply.vehicle.work.order', dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'date'), 'total_cost', 'date', granularity),
        )
        fuel_series = self._merge_series(
            self._read_group_series('simply.fleet.fuel.log', dated_domain([('vehicle_id', 'in', vehicle_ids)], 'datetime'), 'total_amount', 'datetime', granularity),
        )
        service_series = self._merge_series(
            self._read_group_series('simply.fleet.vehicle.service', dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'service_date'), 'grand_total', 'service_date', granularity),
            self._read_group_series('simply.vehicle.work.order', dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'date'), 'total_cost', 'date', granularity),
        )
        if LogbookLine is not None:
            trip_series = self._merge_series(
                self._read_group_series('simply.fleet.logbook.line', dated_domain([('logbook_id.vehicle_id', 'in', vehicle_ids)], 'date'), 'total_km', 'date', granularity),
            )
        else:
            trip_series = {'labels': [], 'data': []}

        fuel_fleet_metrics, fuel_vehicle_breakdown = fuel_metrics()
        fuel_tab = tab(range_fuel, fuel_series, fuel_vehicle_breakdown)
        fuel_tab.update(fuel_fleet_metrics)

        # Computed fresh from fuel logs in the selected range (rather than
        # the vehicle's stored average_efficiency field, which only
        # recomputes when fuel_log_count changes and can go stale for
        # records created outside the normal create() flow).
        average_mileage = fuel_fleet_metrics['fuel_efficiency']

        service_breakdown = vehicle_breakdown(False, True, True)
        service_count = Service.search_count(dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'service_date')) \
            + WorkOrder.search_count(dated_domain([('vehicle_id', 'in', vehicle_ids), ('state', '!=', 'cancelled')], 'date'))
        service_tab = tab(range_service + range_wo, service_series, service_breakdown)
        service_tab['service_count'] = service_count

        other_expense_tab = tab(0.0, {'labels': [], 'data': []}, [])
        other_expense_tab['other_expense_count'] = 0

        combined_range_cost = range_fuel + range_service + range_wo
        trip_tab = {
            'total_trips': int(total_trips_range),
            'total_distance': round(total_km_range, 2),
            'avg_fuel_cost_per_trip': round(range_fuel / total_trips_range, 2) if total_trips_range else 0.0,
            'avg_expense_per_trip': round(combined_range_cost / total_trips_range, 2) if total_trips_range else 0.0,
            'avg_income_per_trip': 0.0,
            'avg_speed_per_trip': 0.0,
            'series': trip_series,
            'vehicle_breakdown': [],
        }

        stats_tabs = {
            'total': tab(range_fuel + range_service + range_wo, total_series, vehicle_breakdown(True, True, True)),
            'fuel': fuel_tab,
            'service': service_tab,
            'other_expense': other_expense_tab,
            'trip': trip_tab,
        }

        vehicle_downtime = self._compute_vehicle_downtime(vehicle_ids, start_date, end_date)

        return {
            'filters': {
                'groups': [{'id': g.id, 'name': g.name} for g in groups],
                'vehicles': all_vehicle_list,
                'equipment': all_equipment_list,
            },
            'kpis': {
                'total_cost_ownership': round(total_cost_ownership, 2),
                'total_expense': round(total_expense, 2),
                'vehicle_downtime': vehicle_downtime,
                'assets_out_of_service': assets_out_of_service,
                'overdue_maintenance_count': len(maintenance_overdue),
                'overdue_renewal_count': len(renewal_overdue),
                'average_mileage': average_mileage,
                'open_issues': open_issues_count,
                'open_work_orders': open_work_orders,
                'currency_symbol': self.env.company.currency_id.name or '',
            },
            'stats_tabs': stats_tabs,
            'maintenance_reminders': {
                'overdue': maintenance_overdue[:10],
                'due_soon': maintenance_due_soon[:10],
            },
            'vehicle_renewals': {
                'overdue': renewal_overdue[:10],
                'due_soon': renewal_due_soon[:10],
            },
            'missed_inspections': missed_inspections,
        }
