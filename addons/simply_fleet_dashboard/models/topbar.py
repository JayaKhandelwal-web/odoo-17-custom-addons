import json
from datetime import timedelta

from odoo import models, fields, api

GROUP = 'simply_fleet.group_simply_fleet_user'
DISMISSED_PARAM = 'simply_fleet_dashboard.dismissed.%s'
SEEN_PARAM = 'simply_fleet_dashboard.whatsnew_seen.%s'
DUE_SOON_DAYS = 7


class SimplyFleetReleaseNote(models.Model):
    _name = 'simply.fleet.release.note'
    _description = 'Simply Fleet Release Note'
    _order = 'date desc, id desc'

    name = fields.Char(string='Title', required=True)
    tag = fields.Selection([('new', 'New Feature'), ('update', 'Feature Update')], string='Tag',
                           required=True, default='update')
    date = fields.Date(required=True, default=fields.Date.today)
    body = fields.Text(string='Description', required=True)
    link_url = fields.Char(string='Overview Link')
    active = fields.Boolean(default=True)


class SimplyFleetTopbar(models.AbstractModel):
    _inherit = 'simply.fleet.dashboard'

    def _topbar_enabled(self):
        return self.env.user.has_group(GROUP)

    def _param(self, name):
        return name % self.env.uid

    def _dismissed(self):
        raw = self.env['ir.config_parameter'].sudo().get_param(self._param(DISMISSED_PARAM))
        try:
            return set(json.loads(raw)) if raw else set()
        except ValueError:
            return set()

    # ------------------------------------------------------------------
    # Bell — due / overdue reminders
    # ------------------------------------------------------------------

    @api.model
    def get_bell(self):
        if not self._topbar_enabled():
            return {'enabled': False, 'items': []}
        today = fields.Date.today()
        horizon = today + timedelta(days=DUE_SOON_DAYS)
        dismissed = self._dismissed()
        items = []

        for r in self.env['simply.fleet.maintenance.reminder'].search(
                [('active', '=', True), ('due_date', '!=', False), ('due_date', '<=', horizon)]):
            items.append({
                'key': f'mr:{r.id}', 'title': 'Scheduled Maintenance', 'date': r.due_date,
                'text': f'{r.task_id.name or "Maintenance"} due for {r.vehicle_id.name} on '
                        f'{r.due_date.strftime("%d %b %Y")}',
            })
        for d in self.env['simply.fleet.document'].search(
                [('active', '=', True), ('expiry_date', '!=', False), ('expiry_date', '<=', horizon)]):
            verb = 'expired on' if d.expiry_date < today else 'expires on'
            items.append({
                'key': f'doc:{d.id}', 'title': 'Vehicle Renewal', 'date': d.expiry_date,
                'text': f'{d.name or "Document"} for {d.vehicle_id.name} {verb} {d.expiry_date.strftime("%d %b %Y")}',
            })

        items = [i for i in items if i['key'] not in dismissed]
        items.sort(key=lambda i: i['date'], reverse=True)
        total = len(items)
        items = items[:100]
        for i in items:
            i['date'] = i['date'].strftime('%d %b %Y')
        return {'enabled': True, 'items': items, 'total': total}

    @api.model
    def dismiss_notifications(self, keys):
        dismissed = self._dismissed() | set(keys)
        self.env['ir.config_parameter'].sudo().set_param(
            self._param(DISMISSED_PARAM), json.dumps(sorted(dismissed)[-2000:]))
        return True

    # ------------------------------------------------------------------
    # Megaphone — what's new
    # ------------------------------------------------------------------

    @api.model
    def get_whats_new(self):
        if not self._topbar_enabled():
            return {'enabled': False, 'notes': [], 'unread': False}
        notes = self.env['simply.fleet.release.note'].search([])
        seen = self.env['ir.config_parameter'].sudo().get_param(self._param(SEEN_PARAM)) or ''
        latest = max(notes.mapped('create_date'), default=False)
        return {
            'enabled': True,
            'unread': bool(latest) and fields.Datetime.to_string(latest) > seen,
            'notes': [{
                'id': n.id, 'title': n.name, 'tag': n.tag,
                'tag_label': dict(n._fields['tag'].selection)[n.tag],
                'date': n.date.strftime('%d %b %Y'), 'body': n.body, 'link': n.link_url or '',
            } for n in notes],
        }

    @api.model
    def mark_whats_new_seen(self):
        self.env['ir.config_parameter'].sudo().set_param(
            self._param(SEEN_PARAM), fields.Datetime.to_string(fields.Datetime.now()))
        return True
