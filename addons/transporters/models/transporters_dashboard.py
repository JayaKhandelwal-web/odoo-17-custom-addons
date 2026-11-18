from odoo import models, api, fields
from datetime import timedelta
import calendar


TILE_DEFS = {
    'quotes': {'label': 'Quotes', 'color': 'orange'},
    'day_sales': {'label': 'Day Sales', 'color': 'grey'},
    'weekly_sales': {'label': 'Weekly Sales', 'color': 'blue'},
    'month_sales': {'label': 'Month Sales', 'color': 'grey'},
    'unallocated': {'label': 'Unallocated', 'color': 'yellow'},
    'unconfirmed': {'label': 'Unconfirmed', 'color': 'yellow'},
    'jobs_today': {'label': 'Jobs Today', 'color': 'yellow'},
    'jobs_tomorrow': {'label': 'Jobs Tomorrow', 'color': 'yellow'},
    'unpaid': {'label': 'Unpaid', 'color': 'red'},
    'part_paid': {'label': 'Part Paid', 'color': 'red'},
}


class TransportersDashboard(models.AbstractModel):
    _name = 'transporters.dashboard'
    _description = 'Transporters Dashboard API'

    # ------------------------------------------------------------------
    # Domain builders
    # ------------------------------------------------------------------

    def _base_domain(self, tile_key, today, tomorrow, week_start, week_end, month_start, month_end):
        active_states = ['confirmed', 'unconfirmed', 'completed']
        if tile_key == 'quotes':
            return [('state', '=', 'quote')]
        if tile_key == 'day_sales':
            return [('order_date', '=', today), ('state', 'in', active_states)]
        if tile_key == 'weekly_sales':
            return [('order_date', '>=', week_start), ('order_date', '<=', week_end), ('state', 'in', active_states)]
        if tile_key == 'month_sales':
            return [('order_date', '>=', month_start), ('order_date', '<=', month_end), ('state', 'in', active_states)]
        if tile_key == 'unallocated':
            return ['&', ('state', 'in', ['confirmed', 'unconfirmed']),
                    '|', ('vehicle_id', '=', False), ('driver_id', '=', False)]
        if tile_key == 'unconfirmed':
            return [('state', '=', 'unconfirmed')]
        if tile_key == 'jobs_today':
            return [('travel_date', '=', today), ('state', 'in', active_states)]
        if tile_key == 'jobs_tomorrow':
            return [('travel_date', '=', tomorrow), ('state', 'in', active_states)]
        if tile_key == 'unpaid':
            return [('payment_state', '=', 'not_paid'), ('state', 'in', active_states)]
        if tile_key == 'part_paid':
            return [('payment_state', '=', 'partial'), ('state', 'in', active_states)]
        return []

    def _scope(self, domain, scope):
        domain = list(domain) + [('company_id', '=', self.env.company.id)]
        if scope == 'me':
            domain += [('user_id', '=', self.env.uid)]
        return domain

    def _count_amount(self, domain):
        Order = self.env['transporters.order']
        orders = Order.search(domain)
        return len(orders), sum(orders.mapped('amount_total'))

    # ------------------------------------------------------------------
    # Main entry point
    # ------------------------------------------------------------------

    @api.model
    def get_dashboard_data(self):
        today = fields.Date.context_today(self)
        tomorrow = today + timedelta(days=1)
        week_start = today - timedelta(days=today.weekday())
        week_end = week_start + timedelta(days=6)
        month_start = today.replace(day=1)
        month_end = today.replace(day=calendar.monthrange(today.year, today.month)[1])

        last_week_start = week_start - timedelta(days=7)
        last_week_end = week_end - timedelta(days=7)
        last_same_day = today - timedelta(days=7)
        prev_month_end = month_start - timedelta(days=1)
        prev_month_start = prev_month_end.replace(day=1)

        tiles = {}
        for key in TILE_DEFS:
            base = self._base_domain(key, today, tomorrow, week_start, week_end, month_start, month_end)
            me_count, me_amount = self._count_amount(self._scope(base, 'me'))
            all_count, all_amount = self._count_amount(self._scope(base, 'all'))

            tile = {
                'label': TILE_DEFS[key]['label'],
                'color': TILE_DEFS[key]['color'],
                'me': {'count': me_count, 'amount': me_amount},
                'all': {'count': all_count, 'amount': all_amount},
            }

            if key == 'day_sales':
                badge_domain = [('order_date', '=', last_same_day), ('state', 'in', ['confirmed', 'unconfirmed', 'completed'])]
                _, badge_amount = self._count_amount(self._scope(badge_domain, 'all'))
                tile['badge_label'] = 'Last ' + last_same_day.strftime('%a')
                tile['badge_amount'] = badge_amount
            elif key == 'weekly_sales':
                badge_domain = [('order_date', '>=', last_week_start), ('order_date', '<=', last_week_end),
                                 ('state', 'in', ['confirmed', 'unconfirmed', 'completed'])]
                _, badge_amount = self._count_amount(self._scope(badge_domain, 'all'))
                tile['badge_label'] = 'Last wk'
                tile['badge_amount'] = badge_amount
            elif key == 'month_sales':
                badge_domain = [('order_date', '>=', prev_month_start), ('order_date', '<=', prev_month_end),
                                 ('state', 'in', ['confirmed', 'unconfirmed', 'completed'])]
                _, badge_amount = self._count_amount(self._scope(badge_domain, 'all'))
                tile['badge_label'] = 'Last mo'
                tile['badge_amount'] = badge_amount

            tiles[key] = tile

        return {
            'tiles': tiles,
            'currency_symbol': self.env.company.currency_id.symbol or '',
        }

    @api.model
    def get_tile_orders(self, tile_key, scope='all'):
        today = fields.Date.context_today(self)
        tomorrow = today + timedelta(days=1)
        week_start = today - timedelta(days=today.weekday())
        week_end = week_start + timedelta(days=6)
        month_start = today.replace(day=1)
        month_end = today.replace(day=calendar.monthrange(today.year, today.month)[1])

        base = self._base_domain(tile_key, today, tomorrow, week_start, week_end, month_start, month_end)
        domain = self._scope(base, scope)
        orders = self.env['transporters.order'].search(domain, limit=200)

        return {
            'title': ('My ' if scope == 'me' else 'All ') + TILE_DEFS.get(tile_key, {}).get('label', 'Orders'),
            'rows': [{
                'id': o.id,
                'order': o.name,
                'customer': o.customer_id.name or '',
                'travel_date': fields.Date.to_string(o.travel_date) if o.travel_date else '',
                'vehicle': o.vehicle_id.name or '',
                'driver': o.driver_id.name or '',
                'amount': o.amount_total,
                'payment_state': o.payment_state,
                'state': o.state,
            } for o in orders],
        }
