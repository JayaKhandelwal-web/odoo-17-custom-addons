import logging
from datetime import datetime, timedelta

import pytz
from dateutil.relativedelta import relativedelta

from odoo import _, api, fields, models
from odoo.exceptions import UserError

_logger = logging.getLogger(__name__)

MANAGER_GROUP = 'simply_fleet.group_simply_fleet_manager'
FREQUENCIES = ('daily', 'weekly', 'monthly')
SETTINGS_XMLID = 'simply_fleet_dashboard.ai_insight_settings_main'


def _date_label(d):
    return f'{d.strftime("%b")} {d.day}, {d.year}'


class SimplyFleetAiInsight(models.Model):
    """One stored finding per (check, subject), refreshed by the scheduled run.

    The checks themselves live in ai_insight_checks.py as ``_check_<id>`` methods;
    this file owns the catalogue, the runner and the storage.
    """
    _name = 'simply.fleet.ai.insight'
    _description = 'Fleet AI Insight'
    _order = 'sequence, id'

    # (check_id, severity, module, sequence). Order here is the display order.
    # A check is implemented as `_check_<id>(today, now)` where <id> is lower-cased
    # with '-' replaced by '_' (e.g. WO-02 -> _check_wo_02) and returns None (nothing
    # to report) or a dict with title, narrative, supporting_data and optional
    # action_xmlid / subject_key.
    CATALOGUE = [
        ('WO-02', 'critical', 'work_orders', 10),
        ('RM-01', 'warning', 'reminders', 20),
        ('RM-02', 'warning', 'reminders', 30),
        ('RM-04', 'info', 'reminders', 40),
        ('ODO-01', 'info', 'data_health', 50),
    ]

    check_id = fields.Char(required=True)
    subject_key = fields.Char(required=True, default='fleet')
    module = fields.Char(required=True)
    severity = fields.Selection([
        ('critical', 'Critical'), ('warning', 'Warning'), ('info', 'Info')], required=True)
    sequence = fields.Integer(group_operator=None)
    title = fields.Char()
    narrative = fields.Text()
    supporting_data = fields.Json()
    action_xmlid = fields.Char()
    first_seen_at = fields.Datetime()
    last_seen_at = fields.Datetime()

    _sql_constraints = [
        ('check_subject_uniq', 'UNIQUE(check_id, subject_key)',
         'A finding already exists for this check and subject.'),
    ]

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    @api.model
    def _get_settings(self):
        settings = self.env.ref(SETTINGS_XMLID, raise_if_not_found=False)
        if settings and settings.exists():
            return settings
        return self.env['simply.fleet.ai.insight.settings'].search([], limit=1)

    @api.model
    def _get_run_tz(self):
        """Timezone that defines the 'run day': company, then admin user, then UTC."""
        tz_name = self.env.company.partner_id.tz
        if not tz_name:
            admin = self.env.ref('base.user_admin', raise_if_not_found=False)
            tz_name = admin.tz if admin else False
        try:
            return pytz.timezone(tz_name or 'UTC')
        except pytz.UnknownTimeZoneError:
            return pytz.utc

    @api.model
    def _local_date(self, dt, tz):
        """Calendar date of a naive-UTC datetime in the given timezone."""
        return pytz.utc.localize(dt).astimezone(tz).date()

    @api.model
    def _get_check_method(self, check_id):
        method = getattr(self, '_check_' + check_id.replace('-', '_').lower(), None)
        return method if callable(method) else None

    @api.model
    def _is_due(self, today=None, now=None):
        """True when the stored settings say a run should happen on `today`."""
        settings = self._get_settings()
        if not settings:
            return True  # record deleted: run so that _run_insights re-creates it
        if not settings.is_active:
            return False
        if not settings.last_run_at:
            return True
        now = now or fields.Datetime.now()
        tz = self._get_run_tz()
        today = today or self._local_date(now, tz)
        last_date = self._local_date(settings.last_run_at, tz)
        if settings.frequency == 'daily':
            return today >= last_date + timedelta(days=1)
        if settings.frequency == 'monthly':
            return today >= last_date + relativedelta(months=1)
        return today >= last_date + timedelta(days=7)

    # ------------------------------------------------------------------
    # Scheduler
    # ------------------------------------------------------------------

    @api.model
    def _cron_run_insights(self):
        settings = self._get_settings()
        if settings and not settings.is_active:
            return  # paused: do not touch last_run_at
        if not self._is_due():
            return
        self._run_insights()

    @api.model
    def _run_insights(self, today=None, now=None):
        """Run every catalogued check and replace the stored findings."""
        # sudo: the run is a company-wide snapshot that must not depend on the record
        # rules of whoever triggers it (e.g. a User limited to their own work orders).
        self = self.sudo()
        now = now or fields.Datetime.now()
        today = today or self._local_date(now, self._get_run_tz())

        existing = {(r.check_id, r.subject_key): r for r in self.search([])}
        produced = set()
        for check_id, severity, module, sequence in self.CATALOGUE:
            method = self._get_check_method(check_id)
            if method is None:
                _logger.warning('AI Insights: no check implemented for %s, skipping', check_id)
                continue
            try:
                with self.env.cr.savepoint():
                    result = method(today, now)
                    if not result:
                        continue
                    subject_key = result.get('subject_key') or 'fleet'
                    vals = {
                        'severity': severity,
                        'module': module,
                        'sequence': sequence,
                        'title': result.get('title') or '',
                        'narrative': result.get('narrative') or '',
                        'supporting_data': result.get('supporting_data') or {},
                        'action_xmlid': result.get('action_xmlid') or False,
                        'last_seen_at': now,
                    }
                    record = existing.get((check_id, subject_key))
                    if record:
                        record.write(vals)
                    else:
                        record = self.create(dict(
                            vals, check_id=check_id, subject_key=subject_key, first_seen_at=now))
                        existing[(check_id, subject_key)] = record
                    produced.add((check_id, subject_key))
            except Exception:  # noqa: BLE001 - one broken check must not stop the others
                _logger.exception('AI Insights: check %s failed, skipping', check_id)

        stale = self.browse([r.id for key, r in existing.items() if key not in produced])
        stale.unlink()

        settings = self._get_settings()
        if not settings:
            settings = self.env['simply.fleet.ai.insight.settings'].create({})
        settings.last_run_at = now
        return True


class SimplyFleetAiInsightSettings(models.Model):
    """Single company-wide settings record (xmlid ai_insight_settings_main)."""
    _name = 'simply.fleet.ai.insight.settings'
    _description = 'Fleet AI Insights Settings'

    is_active = fields.Boolean(default=True)
    frequency = fields.Selection([
        ('daily', 'Daily'), ('weekly', 'Weekly'), ('monthly', 'Monthly')],
        default='weekly', required=True)
    last_run_at = fields.Datetime()
    paused_by_id = fields.Many2one('res.users', ondelete='set null')
    paused_at = fields.Datetime()
    last_updated_at = fields.Datetime()


class SimplyFleetDashboardInsights(models.AbstractModel):
    _inherit = 'simply.fleet.dashboard'

    # ------------------------------------------------------------------
    # AI Insights read API (never runs checks)
    # ------------------------------------------------------------------

    def _insights_user_tz(self):
        tz_name = self.env.user.tz
        if tz_name:
            try:
                return pytz.timezone(tz_name)
            except pytz.UnknownTimeZoneError:
                pass
        return self.env['simply.fleet.ai.insight']._get_run_tz()

    def _insight_settings_payload(self, settings):
        Insight = self.env['simply.fleet.ai.insight']
        tz = self._insights_user_tz()
        now = fields.Datetime.now()
        today = Insight._local_date(now, tz)
        is_active = settings.is_active if settings else True
        last_run_days = None
        if settings and settings.last_run_at:
            last_run_days = (today - Insight._local_date(settings.last_run_at, tz)).days
        paused = bool(settings) and not is_active
        return {
            'is_active': is_active,
            'frequency': settings.frequency if settings else 'weekly',
            'has_run': bool(settings and settings.last_run_at),
            'last_run_days': last_run_days,
            'paused_by_name': settings.paused_by_id.name if paused and settings.paused_by_id else '',
            'paused_at_label': _date_label(Insight._local_date(settings.paused_at, tz))
            if paused and settings.paused_at else '',
            'can_manage': self.env.user.has_group(MANAGER_GROUP),
            'current_user_name': self.env.user.name,
            'today_label': _date_label(today),
        }

    @api.model
    def get_insights_panel(self):
        Insight = self.env['simply.fleet.ai.insight']
        settings = Insight._get_settings()
        currency = self.env.company.currency_id
        insights = [{
            'id': r.id,
            'check_id': r.check_id,
            'module': r.module,
            'severity': r.severity,
            'title': r.title or '',
            'narrative': r.narrative or '',
            'supporting_data': r.supporting_data or {},
            'action': r.action_xmlid or False,
        } for r in Insight.search([])]
        return {
            'settings': self._insight_settings_payload(settings),
            'currency': {'symbol': currency.symbol, 'position': currency.position},
            'insights': insights,
        }

    @api.model
    def save_insight_settings(self, is_active, frequency):
        if not self.env.user.has_group(MANAGER_GROUP):
            raise UserError(_("Only Fleet Managers can change AI Insights settings."))
        settings = self.env['simply.fleet.ai.insight']._get_settings()
        if not settings:
            # sudo: self-heal a deleted settings record; Managers have no create right.
            settings = self.env['simply.fleet.ai.insight.settings'].sudo().create({})
        is_active = bool(is_active)
        now = fields.Datetime.now()
        vals = {'is_active': is_active, 'last_updated_at': now}
        if frequency in FREQUENCIES:
            vals['frequency'] = frequency
        if settings.is_active and not is_active:
            vals.update(paused_by_id=self.env.uid, paused_at=now)
        elif not settings.is_active and is_active:
            vals.update(paused_by_id=False, paused_at=False)
        # sudo: Managers have read-only ACL on settings so the only way to change them
        # is this method, which has just verified the Manager group above.
        settings.sudo().write(vals)
        return self._insight_settings_payload(settings)

    @api.model
    def get_insights_intro_state(self):
        settings = self.env['simply.fleet.ai.insight']._get_settings()
        return {
            'show': bool(not self.env.user.sf_ai_intro_seen and settings and settings.last_run_at),
            'frequency': settings.frequency if settings else 'weekly',
            'can_manage': self.env.user.has_group(MANAGER_GROUP),
        }

    @api.model
    def mark_insights_intro_seen(self):
        self.env.user.write({'sf_ai_intro_seen': True})
        return True
