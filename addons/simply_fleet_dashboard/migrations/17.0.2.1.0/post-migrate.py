import json
import logging

from odoo import SUPERUSER_ID, api, fields

_logger = logging.getLogger(__name__)

PARAM_KEY = 'simply_fleet_dashboard.insights'
SETTINGS_XMLID = 'simply_fleet_dashboard.ai_insight_settings_main'
FREQUENCIES = ('daily', 'weekly', 'monthly')


def migrate(cr, version):
    """Move the legacy ir.config_parameter insights settings onto the
    settings record. The legacy 'last_run' is ignored on purpose. Idempotent:
    a no-op once the legacy parameter is gone."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    params = env['ir.config_parameter']
    raw = params.get_param(PARAM_KEY)
    if not raw:
        return
    settings = env.ref(SETTINGS_XMLID, raise_if_not_found=False)
    if not settings:
        # Nothing to write onto; keep the legacy value for a later run.
        return

    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        data = {}
    if not isinstance(data, dict):
        data = {}

    enabled = data.get('enabled', True)
    if isinstance(enabled, str):
        enabled = enabled.strip().lower() not in ('false', '0', 'no', 'off', '')
    vals = {'is_active': True if enabled is None else bool(enabled)}
    if data.get('frequency') in FREQUENCIES:
        vals['frequency'] = data['frequency']
    if not vals['is_active']:
        vals['paused_at'] = fields.Datetime.now()
        vals['paused_by_id'] = False
    settings.write(vals)

    params.search([('key', '=', PARAM_KEY)]).unlink()
    _logger.info(
        "simply_fleet_dashboard: migrated legacy AI insights settings %s",
        vals)
