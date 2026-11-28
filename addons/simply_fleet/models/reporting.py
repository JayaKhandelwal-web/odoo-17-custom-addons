from odoo import models, fields, api
from datetime import timedelta, datetime, time


class SimplyFleetReporting(models.AbstractModel):
    """Backs the Reporting chat page (sf_reporting_form.js).

    No external LLM is configured, so this answers a fixed set of report
    types by computing real numbers from the fleet data directly, matched
    against the user's prompt with simple keyword rules — not general
    free-form AI understanding.
    """
    _name = 'simply.fleet.reporting'
    _description = 'Fleet Reporting (data-driven)'

    @api.model
    def generate_report(self, prompt):
        text = (prompt or '').lower()
        if 'cost of ownership' in text or 'total cost' in text:
            return self._report_cost_of_ownership()
        if 'service task' in text:
            return self._report_service_tasks()
        if 'expensive' in text and ('maintain' in text or 'vehicle' in text or 'asset' in text):
            return self._report_top_expensive()
        if 'downtime' in text:
            return self._report_downtime()
        return (
            "I can currently generate these report types from your real fleet data:\n"
            "- Total cost of ownership for all assets\n"
            "- Service tasks performed in the last year\n"
            "- Top 5 most expensive vehicles to maintain\n"
            "- Vehicles with the most downtime in the past year\n\n"
            "Try one of the example prompts, or a question close to those. "
            "Free-form understanding of any question needs a connected AI API key, which isn't set up yet."
        )

    def _vehicles(self):
        return self.env['simply.fleet.vehicle'].search([])

    def _currency_symbol(self):
        return self.env.company.currency_id.symbol or ''

    def _report_cost_of_ownership(self):
        Fuel = self.env['simply.fleet.fuel.log']
        Service = self.env['simply.fleet.vehicle.service']
        WorkOrder = self.env['simply.vehicle.work.order']
        Document = self.env['simply.fleet.document']
        vehicles = self._vehicles()
        if not vehicles:
            return "You don't have any vehicles yet."

        rows = []
        grand_total = 0.0
        for v in vehicles:
            fuel_cost = sum(Fuel.search([('vehicle_id', '=', v.id)]).mapped('total_amount'))
            service_cost = sum(Service.search([('vehicle_id', '=', v.id), ('state', '!=', 'cancelled')]).mapped('grand_total'))
            wo_cost = sum(WorkOrder.search([('vehicle_id', '=', v.id), ('state', '!=', 'cancelled')]).mapped('total_cost'))
            renewal_cost = sum(Document.search([('vehicle_id', '=', v.id)]).mapped('renewal_cost'))
            total = fuel_cost + service_cost + wo_cost + renewal_cost
            rows.append((v.name, total))
            grand_total += total
        rows.sort(key=lambda r: -r[1])

        cur = self._currency_symbol()
        lines = ["Total Cost of Ownership by asset:\n"]
        for name, total in rows:
            lines.append(f"- {name}: {cur}{total:,.2f}")
        lines.append(f"\nFleet total: {cur}{grand_total:,.2f}")
        return "\n".join(lines)

    def _report_service_tasks(self):
        Service = self.env['simply.fleet.vehicle.service']
        since = fields.Date.today() - timedelta(days=365)
        services = Service.search([('service_date', '>=', since)], order='service_date desc')
        if not services:
            return "No service tasks were recorded in the last year."

        lines = [f"Service tasks performed in the last year ({len(services)} total):\n"]
        for s in services[:50]:
            task = s.service_task_display or 'Service'
            date_label = s.service_date.strftime('%b %d, %Y') if s.service_date else '-'
            lines.append(f"- {s.vehicle_id.name}: {task} on {date_label}")
        if len(services) > 50:
            lines.append(f"\n...and {len(services) - 50} more.")
        return "\n".join(lines)

    def _report_top_expensive(self):
        Service = self.env['simply.fleet.vehicle.service']
        WorkOrder = self.env['simply.vehicle.work.order']
        vehicles = self._vehicles()

        rows = []
        for v in vehicles:
            service_cost = sum(Service.search([('vehicle_id', '=', v.id), ('state', '!=', 'cancelled')]).mapped('grand_total'))
            wo_cost = sum(WorkOrder.search([('vehicle_id', '=', v.id), ('state', '!=', 'cancelled')]).mapped('total_cost'))
            total = service_cost + wo_cost
            if total:
                rows.append((v.name, total))
        if not rows:
            return "No maintenance costs have been recorded yet."
        rows.sort(key=lambda r: -r[1])

        cur = self._currency_symbol()
        lines = ["Top 5 most expensive vehicles to maintain:\n"]
        for i, (name, total) in enumerate(rows[:5], 1):
            lines.append(f"{i}. {name}: {cur}{total:,.2f}")
        return "\n".join(lines)

    def _report_downtime(self):
        vehicles = self._vehicles()
        label_to_state = {'Active': 'active', 'In Maintenance': 'maintenance', 'Inactive': 'inactive'}
        window_start = datetime.combine(fields.Date.today() - timedelta(days=365), time.min)
        window_end = fields.Datetime.now()

        # sudo reason: mail.tracking.value is readable by the system group only. The read is
        # limited to the 'state' field of vehicles the caller can already see (`vehicles`) and
        # only timestamps / state values are used.
        tracking = self.env['mail.tracking.value'].sudo().search([
            ('mail_message_id.model', '=', 'simply.fleet.vehicle'),
            ('mail_message_id.res_id', 'in', vehicles.ids),
            ('field_id.name', '=', 'state'),
        ])
        events_by_vehicle = {}
        for tv in tracking:
            vid = tv.mail_message_id.res_id
            events_by_vehicle.setdefault(vid, []).append((tv.mail_message_id.create_date, tv.new_value_char))

        rows = []
        for v in vehicles:
            events = sorted(events_by_vehicle.get(v.id, []), key=lambda e: e[0])
            if not events:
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
            total = timedelta()
            for dt, label in events[idx:]:
                if dt >= window_end:
                    break
                if current_state in ('maintenance', 'inactive') and dt > cursor:
                    total += (dt - cursor)
                cursor = dt
                current_state = label_to_state.get(label, current_state)
            if cursor < window_end and current_state in ('maintenance', 'inactive'):
                total += (window_end - cursor)
            if total.total_seconds() > 0:
                rows.append((v.name, total))

        if not rows:
            return "No vehicle downtime is on record for the past year (based on tracked status changes)."
        rows.sort(key=lambda r: -r[1].total_seconds())

        lines = ["Vehicles with the most downtime in the past year:\n"]
        for name, total in rows:
            lines.append(f"- {name}: {self._format_timedelta(total)}")
        return "\n".join(lines)

    def _format_timedelta(self, td):
        total_seconds = int(td.total_seconds())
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
