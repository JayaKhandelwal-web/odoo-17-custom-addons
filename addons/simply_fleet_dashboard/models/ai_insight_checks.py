from datetime import date, datetime, timedelta

from odoo import models

from .dashboard_metrics import plural

OPEN_WO_STATES = ['draft', 'confirmed', 'in_progress', 'paused']

# Renewal cycle (days) assumed for expired Documents, which carry no interval.
DOCUMENT_CYCLE_DAYS = 365
STALLED_WO_DAYS = 14
MAX_DATA_ROWS = 200
ODOMETER_STALE_DAYS = 90
TOP_ROWS = 2

# Only live vehicles count; archived (active=False) ones are dropped by the
# related-field domain, "inactive" by the state clause.
LIVE_VEHICLE = [('vehicle_id.active', '=', True), ('vehicle_id.state', '!=', 'inactive')]


def _txt(value):
    """Name safe for the narrative markdown: no '*' (bold markers), one line."""
    return ' '.join((value or '').replace('*', '').split())


def _join(parts):
    """'a', 'a and b', 'a, b and c'."""
    if len(parts) <= 1:
        return ''.join(parts)
    return ', '.join(parts[:-1]) + ' and ' + parts[-1]


class SimplyFleetAiInsightChecks(models.Model):
    """Rule implementations for the AI Insights catalogue.

    Each check is a method `_check_<id>(self, today, now)` (see CATALOGUE in
    ai_insight.py) returning None or a dict of title/narrative/supporting_data.
    """
    _inherit = 'simply.fleet.ai.insight'

    # ------------------------------------------------------------------
    # Shared collectors. Each does one search per model (no per-record queries).
    # ------------------------------------------------------------------
    def _ai_overdue_records(self, model, today):
        """Past-due, active, dated records of an active vehicle as dicts."""
        recs = self.env[model].search(
            [('due_date', '!=', False), ('due_date', '<', today)] + LIVE_VEHICLE)
        out = []
        for r in recs:
            interval = r.recurring_interval_days or 0
            if r.is_recurring and interval <= 0:
                continue  # odometer-only reminder: ignored
            out.append({
                'vehicle': r.vehicle_id.name or '',
                'vehicle_id': r.vehicle_id.id,
                'task': r.task_id.name or '',
                'due': r.due_date,
                'd': (today - r.due_date).days,
                'recurring': bool(r.is_recurring),
                'cycle': interval if r.is_recurring else 0,
            })
        return out

    def _ai_lapsed_documents(self, today):
        """Expired, active documents of active vehicles that no newer active
        document of the same vehicle and document name supersedes."""
        docs = self.env['simply.fleet.document'].search(LIVE_VEHICLE)
        # latest expiry per (vehicle, document name) among all active documents;
        # a document without expiry date never lapses, so it supersedes any other.
        latest = {}
        for doc in docs:
            key = (doc.vehicle_id.id, doc.document_name_id.id)
            latest[key] = max(doc.expiry_date or date.max, latest.get(key, date.min))
        out = []
        for doc in docs:
            if not doc.expiry_date or doc.expiry_date >= today:
                continue
            if latest[(doc.vehicle_id.id, doc.document_name_id.id)] > doc.expiry_date:
                continue  # superseded by a newer document
            out.append({
                'vehicle': doc.vehicle_id.name or '',
                'vehicle_id': doc.vehicle_id.id,
                'task': doc.document_name_id.name or doc.name or '',
                'due': doc.expiry_date,
                'd': (today - doc.expiry_date).days,
                'recurring': True,
                'cycle': DOCUMENT_CYCLE_DAYS,
            })
        return out

    # ------------------------------------------------------------------
    # WO-02 Stalled work orders
    # ------------------------------------------------------------------
    def _check_wo_02(self, today, now):
        WO = self.env['simply.vehicle.work.order']
        wos = WO.search([
            ('state', 'in', OPEN_WO_STATES),
            ('date', '!=', False),
            ('date', '<=', today - timedelta(days=STALLED_WO_DAYS)),
        ])
        if not wos:
            return None
        labels = dict(WO._fields['state']._description_selection(self.env))
        items = [((today - w.date).days, w) for w in wos]
        items.sort(key=lambda t: -t[0])
        n = len(items)
        top_days, top_wo = items[0]
        top_name = _txt(top_wo.vehicle_id.name) or 'Workshop / Plot'
        return {
            'title': f'{plural(n, "work order")} stalled, oldest {plural(top_days, "day")}',
            'narrative': (
                f'**{plural(n, "work order")}** open {STALLED_WO_DAYS}+ days. '
                f'Longest: **{top_name}** ({plural(top_days, "day")}). '
                'Check for parts delays or shop capacity.'),
            'supporting_data': {
                'columns': [
                    {'key': 'days_open', 'label': 'Days open', 'type': 'number'},
                    {'key': 'wo_number', 'label': 'WO number', 'type': 'text'},
                    {'key': 'created_date', 'label': 'Created date', 'type': 'date'},
                    {'key': 'vehicle_name', 'label': 'Vehicle name', 'type': 'text'},
                    {'key': 'status', 'label': 'Status', 'type': 'text'},
                ],
                'rows': [{
                    'days_open': d,
                    'wo_number': w.name or '',
                    'created_date': w.date.isoformat(),
                    'vehicle_name': w.vehicle_id.name or 'Workshop / Plot',
                    'status': labels.get(w.state, w.state),
                } for d, w in items[:MAX_DATA_ROWS]],
            },
            'action_xmlid': False,
        }

    # ------------------------------------------------------------------
    # RM-01 Compliance renewals lapsed (within one cycle)
    # ------------------------------------------------------------------
    def _check_rm_01(self, today, now):
        items = [r for r in self._ai_overdue_records('simply.fleet.vehicle.renewal', today)
                 if r['recurring'] and 1 <= r['d'] < r['cycle']]
        items += [r for r in self._ai_lapsed_documents(today) if 1 <= r['d'] < r['cycle']]
        if not items:
            return None
        items.sort(key=lambda r: -r['d'])
        n = len(items)
        vehicles = len({r['vehicle_id'] for r in items})
        top = items[:TOP_ROWS]
        lines = []
        for r in top:
            line = (f"- **{_txt(r['vehicle'])}** — {_txt(r['task'])} expired {plural(r['d'], 'day')} ago, "
                    f"against a {r['cycle']}-day renewal cycle")
            if r['d'] >= 0.9 * r['cycle']:
                line += ' — nearly a full cycle overdue'
            lines.append(line)
        if n > TOP_ROWS:
            lines.append(f'- **+{n - TOP_ROWS} more** lapsed across {plural(vehicles, "vehicle")}')
        lines.append('Operating without current documents risks fines and voided claims.')
        return {
            'title': f'{plural(n, "compliance document")} lapsed across vehicles',
            'narrative': '\n'.join(lines),
            'supporting_data': {
                'columns': [
                    {'key': 'task', 'label': 'Task', 'type': 'text'},
                    {'key': 'due_date', 'label': 'Due date', 'type': 'date'},
                    {'key': 'days_overdue', 'label': 'Days overdue', 'type': 'number'},
                    {'key': 'vehicle_name', 'label': 'Vehicle name', 'type': 'text'},
                ],
                'rows': [{
                    'task': r['task'],
                    'due_date': r['due'].isoformat(),
                    'days_overdue': r['d'],
                    'vehicle_name': r['vehicle'],
                } for r in top],
            },
            'action_xmlid': False,
        }

    # ------------------------------------------------------------------
    # RM-02 Overdue maintenance (within one cycle)
    # ------------------------------------------------------------------
    def _check_rm_02(self, today, now):
        items = [r for r in self._ai_overdue_records('simply.fleet.maintenance.reminder', today)
                 if r['recurring'] and 1 <= r['d'] < r['cycle']]
        if not items:
            return None
        items.sort(key=lambda r: -r['d'])
        n = len(items)
        vehicles = len({r['vehicle_id'] for r in items})
        top = items[:TOP_ROWS]
        lines = [f"- **{_txt(r['vehicle'])}** — {_txt(r['task'])} overdue by {plural(r['d'], 'day')}" for r in top]
        if n > TOP_ROWS:
            lines.append(f'- **+{n - TOP_ROWS} more**')
        lines.append('Overdue maintenance raises the risk of breakdowns and costlier repairs.')
        return {
            'title': (f'{plural(n, "maintenance reminder")} overdue across '
                      f'{plural(vehicles, "vehicle")}'),
            'narrative': '\n'.join(lines),
            'supporting_data': {
                'columns': [
                    {'key': 'task', 'label': 'Task', 'type': 'text'},
                    {'key': 'due_date', 'label': 'Due date', 'type': 'date'},
                    {'key': 'days_overdue', 'label': 'Days overdue', 'type': 'number'},
                    {'key': 'vehicle_name', 'label': 'Vehicle name', 'type': 'text'},
                ],
                'rows': [{
                    'task': r['task'],
                    'due_date': r['due'].isoformat(),
                    'days_overdue': r['d'],
                    'vehicle_name': r['vehicle'],
                } for r in top],
            },
            'action_xmlid': 'simply_fleet.action_sf_maintenance_reminders_client',
        }

    # ------------------------------------------------------------------
    # RM-04 Abandoned reminders (beyond a full cycle / one-off past due)
    # ------------------------------------------------------------------
    def _check_rm_04(self, today, now):
        reminders = self._ai_overdue_records('simply.fleet.maintenance.reminder', today)
        renewals = self._ai_overdue_records('simply.fleet.vehicle.renewal', today)
        documents = self._ai_lapsed_documents(today)

        a_items = [r for r in reminders if r['recurring'] and r['d'] >= r['cycle']]
        b_items = ([r for r in renewals if r['recurring'] and r['d'] >= r['cycle']]
                   + [r for r in documents if r['d'] >= r['cycle']])
        c_items = [r for r in reminders + renewals if not r['recurring'] and r['d'] >= 1]
        a, b, c = len(a_items), len(b_items), len(c_items)
        n = a + b + c
        if not n:
            return None
        oldest = min(r['due'] for r in a_items + b_items + c_items)
        parts = []
        rows = []
        if a:
            parts.append(f'**{plural(a, "maintenance reminder")}**')
            rows.append({'count': a, 'category': 'Maintenance reminders past a full cycle'})
        if b:
            parts.append(f'**{plural(b, "vehicle renewal")}**')
            rows.append({'count': b, 'category': 'Vehicle renewals past a full cycle'})
        if c:
            parts.append(f'**{plural(c, "past-due one-off reminder")}**')
            rows.append({'count': c, 'category': 'Past-due one-off reminders'})
        verb = 'is' if n == 1 else 'are'
        return {
            'title': f'{plural(n, "reminder")} stale beyond a full cycle',
            'narrative': (
                f'{_join(parts)} {verb} more than a full cycle past due, '
                f'{"untouched" if n == 1 else "the longest untouched"} '
                f'since {oldest.strftime("%B %Y")}.\n'
                f'Archiving or rescheduling {"it" if n == 1 else "them"} would cut notification volume and let the '
                'reminders you do act on stand out.'),
            'supporting_data': {
                'columns': [
                    {'key': 'count', 'label': 'Count', 'type': 'number'},
                    {'key': 'category', 'label': 'Category', 'type': 'text'},
                ],
                'rows': rows,
            },
            'action_xmlid': False,
        }

    # ------------------------------------------------------------------
    # ODO-01 Stale odometer readings
    # ------------------------------------------------------------------
    def _check_odo_01(self, today, now):
        vehicles = self.env['simply.fleet.vehicle'].search([('state', '=', 'active')])
        if not vehicles:
            return None
        cutoff = now - timedelta(days=ODOMETER_STALE_DAYS)
        groups = self.env['simply.fleet.fuel.log']._read_group(
            [('vehicle_id', 'in', vehicles.ids), ('datetime', '!=', False)],
            ['vehicle_id'], ['datetime:max'])
        last = {veh.id: dt for veh, dt in groups}
        stale = []
        for v in vehicles:
            dt = last.get(v.id)
            if not dt or dt < cutoff:
                stale.append((v, dt))
        if not stale:
            return None
        # never-read first, then oldest reading first
        stale.sort(key=lambda t: (t[1] is not None, t[1] or datetime.min))
        n, total = len(stale), len(vehicles)
        lines = [f'**{n} of {plural(total, "active vehicle")}** '
                 f'{"has" if n == 1 else "have"} no odometer reading in over {ODOMETER_STALE_DAYS} days.']
        for v, dt in stale[:3]:
            lines.append(f'- **{_txt(v.name)}** — ' + (
                f'last reading {dt.date().isoformat()}' if dt else 'no reading yet'))
        return {
            'title': f'{plural(n, "vehicle")} without a recent odometer reading',
            'narrative': '\n'.join(lines),
            'supporting_data': {
                'columns': [
                    {'key': 'vehicle_name', 'label': 'Vehicle name', 'type': 'text'},
                    {'key': 'last_reading', 'label': 'Last reading', 'type': 'date'},
                ],
                'rows': [{
                    'vehicle_name': v.name or '',
                    'last_reading': dt.date().isoformat() if dt else None,
                } for v, dt in stale[:MAX_DATA_ROWS]],
            },
            'action_xmlid': False,
        }
